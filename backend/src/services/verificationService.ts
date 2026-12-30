import {
  parseTicketQrStructure,
  sha256Hex,
  TicketPayload,
  TicketPayloadSchema,
  verifyEd25519,
} from '../crypto/ed25519';
import { Repository } from '../db/repository';
import {
  AlertSeverity,
  CheckpointRecord,
  ScanMode,
  ScanResult,
  VerificationLogRecord,
} from '../types';

export interface VerifyScanInput {
  eventId: string;
  deviceId: string;
  userId: string;
  qr: string;
  checkpointCode: string;
  trainNo?: string;
  deviceTime: string;
  mode: ScanMode;
}

export interface VerifyScanOutput {
  eventId: string;
  result: ScanResult;
  duplicateEvent: boolean;
  signatureValid: boolean;
  ticket?: Record<string, unknown>;
  previousScans: Array<{
    eventId: string;
    checkpointCode: string;
    deviceId: string | null;
    result: ScanResult;
    deviceTime: string;
  }>;
  serverTime: string;
}

const INVALID_RESULTS = new Set<ScanResult>([
  'MALFORMED',
  'INVALID_SIGNATURE',
  'UNKNOWN_KEY',
  'KEY_REVOKED',
  'TICKET_NOT_FOUND',
  'MODIFIED_TICKET',
  'ALREADY_USED',
  'CANCELLED',
  'EXPIRED',
  'NOT_YET_VALID',
  'SUSPICIOUS',
]);

export async function evaluateAndRecordScan(
  repo: Repository,
  input: VerifyScanInput
): Promise<VerifyScanOutput> {
  const serverTime = new Date().toISOString();

  // Idempotency by eventId
  const existingLog = await repo.getVerificationLogByEventId(input.eventId);
  if (existingLog) {
    const prevLogs = existingLog.ticketId
      ? await repo.getTicketLogs(existingLog.ticketId)
      : [];
    return {
      eventId: existingLog.eventId,
      result: existingLog.result,
      duplicateEvent: true,
      signatureValid: ![
        'MALFORMED',
        'INVALID_SIGNATURE',
        'UNKNOWN_KEY',
        'KEY_REVOKED',
      ].includes(existingLog.result),
      previousScans: prevLogs
        .filter((l) => l.eventId !== existingLog.eventId)
        .map((l) => ({
          eventId: l.eventId,
          checkpointCode: l.checkpointCode,
          deviceId: l.deviceId,
          result: l.result,
          deviceTime: l.deviceTime,
        })),
      serverTime,
    };
  }

  const checkpoint = await repo.getCheckpoint(input.checkpointCode);
  if (!checkpoint) {
    throw new Error(`UNKNOWN_CHECKPOINT:${input.checkpointCode}`);
  }

  // 1. Structure
  const parsed = parseTicketQrStructure(input.qr);
  if (!parsed.ok) {
    return finalizeNonTicketScan(repo, input, checkpoint, 'MALFORMED', false, null, serverTime);
  }

  // 2. Key
  const key = await repo.getKeyByKid(parsed.kid);
  if (!key) {
    const claimedId =
      typeof parsed.rawObj.tid === 'string' ? parsed.rawObj.tid : null;
    return finalizeNonTicketScan(
      repo,
      input,
      checkpoint,
      'UNKNOWN_KEY',
      false,
      claimedId,
      serverTime
    );
  }
  if (key.status === 'REVOKED') {
    const claimedId =
      typeof parsed.rawObj.tid === 'string' ? parsed.rawObj.tid : null;
    return finalizeNonTicketScan(
      repo,
      input,
      checkpoint,
      'KEY_REVOKED',
      false,
      claimedId,
      serverTime
    );
  }

  // 3. Signature
  const sigValid = verifyEd25519(parsed.payloadBytes, parsed.sigBytes, key.publicKey);
  if (!sigValid) {
    const claimedId =
      typeof parsed.rawObj.tid === 'string' ? parsed.rawObj.tid : null;
    return finalizeNonTicketScan(
      repo,
      input,
      checkpoint,
      'INVALID_SIGNATURE',
      false,
      claimedId,
      serverTime
    );
  }

  // 4. Schema + kid match
  const schemaCheck = TicketPayloadSchema.safeParse(parsed.rawObj);
  if (!schemaCheck.success || schemaCheck.data.kid !== key.kid) {
    const claimedId =
      typeof parsed.rawObj.tid === 'string' ? parsed.rawObj.tid : null;
    return finalizeNonTicketScan(
      repo,
      input,
      checkpoint,
      'MALFORMED',
      false,
      claimedId,
      serverTime
    );
  }

  const payload: TicketPayload = schemaCheck.data;

  // 5-7. Record match, cancellation, validity, usage (under per-ticket lock)
  return repo.withTicketLock(payload.tid, async () => {
    const record = await repo.getTicketById(payload.tid);
    if (!record) {
      return finalizeNonTicketScan(
        repo,
        input,
        checkpoint,
        'TICKET_NOT_FOUND',
        true,
        payload.tid,
        serverTime,
        { type: 'TICKET_NOT_FOUND', severity: 'CRITICAL', ticketId: null },
        payload
      );
    }

    const payloadHash = sha256Hex(parsed.payloadBytes);
    const matchesRecord =
      record.sig.payloadHash === payloadHash &&
      record.ticket.serialNo === payload.sn &&
      record.ticket.passengerRef === payload.pr &&
      record.ticket.trainNo === payload.tr &&
      record.ticket.sourceCode === payload.src &&
      record.ticket.destinationCode === payload.dst &&
      record.ticket.journeyDate === payload.jd &&
      record.ticket.travelClass === payload.cls &&
      record.ticket.coach === payload.ch &&
      record.ticket.seat === payload.st &&
      record.ticket.farePaise === payload.fare;

    if (!matchesRecord) {
      return finalizeTicketScan(
        repo,
        input,
        checkpoint,
        payload,
        'MODIFIED_TICKET',
        false,
        serverTime,
        [],
        { type: 'MODIFIED_TICKET', severity: 'HIGH', ticketId: record.ticket.id }
      );
    }

    const prevLogs = await repo.getTicketLogs(record.ticket.id);

    // 6. Cancellation
    if (record.ticket.status === 'CANCELLED') {
      return finalizeTicketScan(
        repo,
        input,
        checkpoint,
        payload,
        'CANCELLED',
        false,
        serverTime,
        prevLogs,
        { type: 'CANCELLED_SCAN', severity: 'MEDIUM', ticketId: record.ticket.id }
      );
    }

    // 7. Validity window
    const evalEpoch =
      input.mode === 'OFFLINE'
        ? Math.floor(new Date(input.deviceTime).getTime() / 1000)
        : Math.floor(new Date(serverTime).getTime() / 1000);

    if (evalEpoch < payload.nbf) {
      return finalizeTicketScan(
        repo,
        input,
        checkpoint,
        payload,
        'NOT_YET_VALID',
        false,
        serverTime,
        prevLogs
      );
    }
    if (evalEpoch > payload.exp) {
      return finalizeTicketScan(
        repo,
        input,
        checkpoint,
        payload,
        'EXPIRED',
        false,
        serverTime,
        prevLogs
      );
    }

    // 8. Usage & duplicate/alert rules (SRS section 6)
    const validPrevLogs = prevLogs.filter((l) =>
      ['VALID', 'RECHECK', 'OFFLINE_VERIFIED'].includes(l.result)
    );

    const deviceTimeMs = new Date(input.deviceTime).getTime();

    // Rule 2: Same device, within 10 minutes of its previous scan, same checkpoint -> RECHECK
    const sameDeviceSameCp = validPrevLogs
      .filter((l) => l.deviceId === input.deviceId && l.checkpointCode === input.checkpointCode)
      .sort((a, b) => b.deviceTime.localeCompare(a.deviceTime))[0];

    if (sameDeviceSameCp) {
      const diffMs = Math.abs(deviceTimeMs - new Date(sameDeviceSameCp.deviceTime).getTime());
      if (diffMs <= 10 * 60 * 1000) {
        return finalizeTicketScan(
          repo,
          input,
          checkpoint,
          payload,
          'RECHECK',
          true,
          serverTime,
          prevLogs
        );
      }
    }

    // Rule 3: Prior use at a different location with implausible travel time, or on a different train -> SUSPICIOUS, alert
    if (validPrevLogs.length > 0) {
      const effectiveTrain = input.trainNo ?? payload.tr;
      const diffTrain = validPrevLogs.some(
        (l) => l.trainNo && effectiveTrain && l.trainNo !== effectiveTrain
      );
      if (diffTrain) {
        return finalizeTicketScan(
          repo,
          input,
          checkpoint,
          payload,
          'SUSPICIOUS',
          false,
          serverTime,
          prevLogs,
          { type: 'DIFFERENT_TRAIN', severity: 'HIGH', ticketId: record.ticket.id }
        );
      }

      for (const prev of validPrevLogs) {
        const prevCp = await repo.getCheckpoint(prev.checkpointCode);
        if (
          prevCp &&
          checkpoint.stationCode &&
          prevCp.stationCode &&
          prevCp.stationCode !== checkpoint.stationCode
        ) {
          const diffMs = Math.abs(deviceTimeMs - new Date(prev.deviceTime).getTime());
          if (diffMs < 30 * 60 * 1000) {
            return finalizeTicketScan(
              repo,
              input,
              checkpoint,
              payload,
              'SUSPICIOUS',
              false,
              serverTime,
              prevLogs,
              { type: 'IMPLAUSIBLE_TRAVEL', severity: 'HIGH', ticketId: record.ticket.id }
            );
          }
        }
      }
    }

    // Rule 4: ENTRY checkpoint and ticket already used at ENTRY -> ALREADY_USED, alert
    const usedAtEntry = validPrevLogs.some((l) => l.checkpointType === 'ENTRY');
    if (checkpoint.type === 'ENTRY' && usedAtEntry) {
      return finalizeTicketScan(
        repo,
        input,
        checkpoint,
        payload,
        'ALREADY_USED',
        false,
        serverTime,
        prevLogs,
        {
          type: input.mode === 'OFFLINE' ? 'OFFLINE_CONFLICT' : 'ALREADY_USED',
          severity: input.mode === 'OFFLINE' ? 'HIGH' : 'MEDIUM',
          ticketId: record.ticket.id,
        }
      );
    }

    // Rule 5: ONBOARD checkpoint and already scanned onboard on the same train -> RECHECK
    if (
      checkpoint.type === 'ONBOARD' &&
      validPrevLogs.some((l) => l.checkpointType === 'ONBOARD')
    ) {
      return finalizeTicketScan(
        repo,
        input,
        checkpoint,
        payload,
        'RECHECK',
        true,
        serverTime,
        prevLogs
      );
    }

    // Rule 6: Otherwise -> VALID
    return finalizeTicketScan(
      repo,
      input,
      checkpoint,
      payload,
      'VALID',
      true,
      serverTime,
      prevLogs
    );
  });
}

async function checkSuspiciousDevice(
  repo: Repository,
  deviceId: string,
  result: ScanResult,
  serverTime: string
): Promise<boolean> {
  if (!INVALID_RESULTS.has(result)) return false;
  const oneMinAgo = new Date(new Date(serverTime).getTime() - 60_000).toISOString();
  const priorInvalid = await repo.countRecentInvalidScansForDevice(deviceId, oneMinAgo);
  return priorInvalid >= 4; // 4 prior + this 1 = 5+ in 1 minute
}

async function finalizeNonTicketScan(
  repo: Repository,
  input: VerifyScanInput,
  checkpoint: CheckpointRecord,
  result: ScanResult,
  signatureValid: boolean,
  claimedTicketId: string | null,
  serverTime: string,
  alert?: { type: string; severity: AlertSeverity; ticketId: string | null },
  ticketPayload?: TicketPayload
): Promise<VerifyScanOutput> {
  const suspiciousDeviceAlert = await checkSuspiciousDevice(
    repo,
    input.deviceId,
    result,
    serverTime
  );

  const log: VerificationLogRecord = {
    eventId: input.eventId,
    ticketId: null,
    claimedTicketId,
    deviceId: input.deviceId,
    userId: input.userId,
    checkpointCode: checkpoint.code,
    checkpointType: checkpoint.type,
    trainNo: input.trainNo ?? ticketPayload?.tr ?? null,
    mode: input.mode,
    result,
    deviceTime: input.deviceTime,
    serverTime,
  };

  await repo.commitScanOutcome({
    log,
    updateUsage: false,
    alert,
    suspiciousDeviceAlert,
  });

  return {
    eventId: input.eventId,
    result,
    duplicateEvent: false,
    signatureValid,
    ...(signatureValid && ticketPayload ? { ticket: ticketPayload } : {}),
    previousScans: [],
    serverTime,
  };
}

async function finalizeTicketScan(
  repo: Repository,
  input: VerifyScanInput,
  checkpoint: CheckpointRecord,
  payload: TicketPayload,
  result: ScanResult,
  updateUsage: boolean,
  serverTime: string,
  prevLogs: VerificationLogRecord[],
  alert?: { type: string; severity: AlertSeverity; ticketId: string | null }
): Promise<VerifyScanOutput> {
  const suspiciousDeviceAlert = await checkSuspiciousDevice(
    repo,
    input.deviceId,
    result,
    serverTime
  );

  const log: VerificationLogRecord = {
    eventId: input.eventId,
    ticketId: payload.tid,
    claimedTicketId: null,
    deviceId: input.deviceId,
    userId: input.userId,
    checkpointCode: checkpoint.code,
    checkpointType: checkpoint.type,
    trainNo: input.trainNo ?? payload.tr,
    mode: input.mode,
    result,
    deviceTime: input.deviceTime,
    serverTime,
  };

  await repo.commitScanOutcome({
    log,
    updateUsage,
    alert,
    suspiciousDeviceAlert,
  });

  return {
    eventId: input.eventId,
    result,
    duplicateEvent: false,
    signatureValid: true,
    ticket: payload,
    previousScans: prevLogs.map((l) => ({
      eventId: l.eventId,
      checkpointCode: l.checkpointCode,
      deviceId: l.deviceId,
      result: l.result,
      deviceTime: l.deviceTime,
    })),
    serverTime,
  };
}
