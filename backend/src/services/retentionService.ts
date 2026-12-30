import { Repository } from '../db/repository';

export interface RetentionOptions {
  scanDays?: number;
  auditDays?: number;
  now?: Date;
}

export interface RetentionCleanupResult {
  skipped: boolean;
  detachedFraudAlerts: number;
  deletedVerificationLogs: number;
  deletedAuditLogs: number;
  scanCutoffIso: string;
  auditCutoffIso: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export async function runRetentionCleanup(
  repo: Repository,
  options: RetentionOptions = {}
): Promise<RetentionCleanupResult> {
  const scanDays = options.scanDays ?? 90;
  const auditDays = options.auditDays ?? 365;
  const nowMs = (options.now ?? new Date()).getTime();

  const scanCutoffIso = new Date(nowMs - scanDays * MS_PER_DAY).toISOString();
  const auditCutoffIso = new Date(nowMs - auditDays * MS_PER_DAY).toISOString();

  if (typeof repo.cleanupExpiredRecords !== 'function') {
    return {
      skipped: true,
      detachedFraudAlerts: 0,
      deletedVerificationLogs: 0,
      deletedAuditLogs: 0,
      scanCutoffIso,
      auditCutoffIso,
    };
  }

  const counts = await repo.cleanupExpiredRecords(scanCutoffIso, auditCutoffIso);
  return {
    ...counts,
    scanCutoffIso,
    auditCutoffIso,
  };
}
