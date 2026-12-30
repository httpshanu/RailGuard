import crypto from 'node:crypto';
import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import {
  encodeBase64Url,
  generateEd25519KeyPair,
  signTicketPayload,
  TicketPayload,
} from '../src/crypto/ed25519';
import { decryptPrivateKey } from '../src/crypto/keyVault';
import { InMemoryRepository } from '../src/db/repository';

const MASTER_KEY = Buffer.from(
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  'hex'
);
const JWT_SECRET = 'test-jwt-secret-min-32-chars-123456';

function validTicketBody(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    passengerName: 'Test User',
    bookingRef: 'PNR123456',
    trainNo: '12018',
    trainName: 'Dehradun Shatabdi',
    source: 'DDN',
    destination: 'NDLS',
    journeyDate: '2027-01-15',
    travelClass: '3A',
    coach: 'B2',
    seat: '32',
    farePaise: 74500,
    validFrom: new Date(now - 3600_000).toISOString(),
    validUntil: new Date(now + 24 * 3600_000).toISOString(),
    ...overrides,
  };
}

describe('RailGuard API Integration Tests (T1 - T18)', () => {
  let repo: InMemoryRepository;
  let app: ReturnType<typeof createApp>;
  let adminToken: string;
  let operatorToken: string;
  let tteToken: string;
  let securityToken: string;
  const device1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const device2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password });
    expect(res.status).toBe(200);
    return res.body.accessToken;
  }

  async function createTicket(token = operatorToken, body = validTicketBody(), idem = uuidv4()) {
    const res = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', idem)
      .send(body);
    return res;
  }

  beforeEach(async () => {
    repo = new InMemoryRepository(MASTER_KEY);
    await repo.init();
    app = createApp(repo, {
      jwtSecret: JWT_SECRET,
      keyEncryptionKey: MASTER_KEY,
      corsOrigins: ['http://localhost:5173'],
      rateLimitDisable: true,
    });

    adminToken = await loginAs('admin@railguard.dev', 'AdminPassword123!');
    operatorToken = await loginAs('operator@railguard.dev', 'OperatorPassword123!');
    tteToken = await loginAs('tte@railguard.dev', 'TtePassword123!');
    securityToken = await loginAs('security@railguard.dev', 'SecurityPassword123!');

    // Register and approve two TTE devices
    await request(app)
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({ deviceId: device1, label: 'TTE Phone 1', appVersion: '1.0.0' });
    await request(app)
      .post('/api/v1/devices/register')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({ deviceId: device2, label: 'TTE Phone 2', appVersion: '1.0.0' });
    await request(app)
      .patch(`/api/v1/admin/devices/${device1}`)
      .set('Authorization', `Bearer ${securityToken}`)
      .send({ status: 'APPROVED' });
    await request(app)
      .patch(`/api/v1/admin/devices/${device2}`)
      .set('Authorization', `Bearer ${securityToken}`)
      .send({ status: 'APPROVED' });
  });

  it('T1 & FR-01/FR-05: creates ticket with masked passengerName, generates PDF, and verifies VALID', async () => {
    // Invalid input -> 400
    const bad = await createTicket(operatorToken, validTicketBody({ destination: 'DDN' }));
    expect(bad.status).toBe(400);

    const created = await createTicket();
    expect(created.status).toBe(201);
    expect(created.body.passengerRef).toBe('T*** U***');
    expect(created.body.qr).toMatch(/^RG1\./);

    // PDF A4 and thermal80
    const pdfA4 = await request(app)
      .get(`/api/v1/tickets/${created.body.ticketId}/pdf?format=a4`)
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(pdfA4.status).toBe(200);
    expect(pdfA4.headers['content-type']).toContain('application/pdf');
    expect(pdfA4.body.slice(0, 4).toString()).toBe('%PDF');

    const pdfThermal = await request(app)
      .get(`/api/v1/tickets/${created.body.ticketId}/pdf?format=thermal80`)
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(pdfThermal.status).toBe(200);

    // Verify online -> VALID
    const verify = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });
    expect(verify.status).toBe(200);
    expect(verify.body.result).toBe('VALID');
    expect(verify.body.signatureValid).toBe(true);
  });

  it('T2 & T3: tampered payload gives INVALID_SIGNATURE; unknown key gives UNKNOWN_KEY', async () => {
    const created = await createTicket();
    const [, pB64, sB64] = created.body.qr.split('.');
    const decoded = Buffer.from(pB64, 'base64url').toString('utf8');
    const tampered = decoded.replace('"3A"', '"1A"');
    const tamperedQr = `RG1.${encodeBase64Url(Buffer.from(tampered, 'utf8'))}.${sB64}`;

    const resT2 = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: tamperedQr,
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });
    expect(resT2.status).toBe(200);
    expect(resT2.body.result).toBe('INVALID_SIGNATURE');

    // T3: signed with unknown key
    const rogue = generateEd25519KeyPair();
    const nowSec = Math.floor(Date.now() / 1000);
    const roguePayload: TicketPayload = {
      v: 1,
      kid: 'rogue-key-99',
      tid: uuidv4(),
      sn: 'RG99999999',
      pr: 'R*** K***',
      tr: '12018',
      src: 'DDN',
      dst: 'NDLS',
      jd: '2027-01-15',
      cls: '3A',
      ch: 'B1',
      st: '10',
      fare: 50000,
      iat: nowSec,
      nbf: nowSec - 60,
      exp: nowSec + 3600,
    };
    const rogueSigned = signTicketPayload(roguePayload, rogue.seed);

    const resT3 = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: rogueSigned.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });
    expect(resT3.status).toBe(200);
    expect(resT3.body.result).toBe('UNKNOWN_KEY');
  });

  it('T4: same device within 10 min gives RECHECK; second ENTRY device after 10 min gives ALREADY_USED', async () => {
    const created = await createTicket();
    const t0 = new Date(Date.now() - 20 * 60_000);
    const t1 = new Date(t0.getTime() + 2 * 60_000);
    const t2 = new Date(t0.getTime() + 15 * 60_000);

    const s1 = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: t0.toISOString(),
      });
    expect(s1.body.result).toBe('VALID');

    const s2 = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: t1.toISOString(),
      });
    expect(s2.body.result).toBe('RECHECK');

    const s3 = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device2,
        qr: created.body.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: t2.toISOString(),
      });
    expect(s3.body.result).toBe('ALREADY_USED');
  });

  it('T5: cancel ticket, then scan online -> CANCELLED and included in revocations', async () => {
    const created = await createTicket();
    const cancel = await request(app)
      .post(`/api/v1/tickets/${created.body.ticketId}/cancel`)
      .set('Authorization', `Bearer ${operatorToken}`)
      .send({ reason: 'Passenger cancelled journey' });
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe('CANCELLED');

    const verify = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });
    expect(verify.body.result).toBe('CANCELLED');

    const rev = await request(app)
      .get('/api/v1/revocations')
      .set('Authorization', `Bearer ${tteToken}`);
    expect(rev.status).toBe(200);
    const revPayload = JSON.parse(Buffer.from(rev.body.payload, 'base64url').toString('utf8'));
    expect(revPayload.typ).toBe('RGREV');
    expect(revPayload.cancelled).toContain(created.body.ticketId);
  });

  it('T8 & T14: two offline phones scan at ENTRY then sync -> conflict alert; repeated batch -> duplicates', async () => {
    const created = await createTicket();
    const t0 = new Date(Date.now() - 30 * 60_000).toISOString();
    const t1 = new Date(Date.now() - 10 * 60_000).toISOString();

    const batch1Id = uuidv4();
    const ev1 = uuidv4();
    const sync1 = await request(app)
      .post('/api/v1/verify/sync')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        batchId: batch1Id,
        deviceId: device1,
        events: [
          {
            eventId: ev1,
            deviceId: device1,
            qr: created.body.qr,
            checkpointCode: 'NDLS-G1',
            deviceTime: t0,
            offlineResult: 'OFFLINE_VERIFIED',
          },
        ],
      });
    expect(sync1.status).toBe(200);
    expect(sync1.body.results[0].result).toBe('VALID');

    // Second offline phone scans same ticket at ENTRY and syncs
    const sync2 = await request(app)
      .post('/api/v1/verify/sync')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        batchId: uuidv4(),
        deviceId: device2,
        events: [
          {
            eventId: uuidv4(),
            deviceId: device2,
            qr: created.body.qr,
            checkpointCode: 'NDLS-G2',
            deviceTime: t1,
            offlineResult: 'OFFLINE_VERIFIED',
          },
        ],
      });
    expect(sync2.status).toBe(200);
    expect(sync2.body.results[0].result).toBe('ALREADY_USED');

    const alerts = await request(app)
      .get('/api/v1/admin/alerts')
      .set('Authorization', `Bearer ${securityToken}`);
    expect(alerts.body.items.some((a: any) => a.type === 'OFFLINE_CONFLICT')).toBe(true);

    // T14: Repeat sync batch -> duplicateEvent: true
    const repeatSync = await request(app)
      .post('/api/v1/verify/sync')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        batchId: batch1Id,
        deviceId: device1,
        events: [
          {
            eventId: ev1,
            deviceId: device1,
            qr: created.body.qr,
            checkpointCode: 'NDLS-G1',
            deviceTime: t0,
          },
        ],
      });
    expect(repeatSync.status).toBe(200);
    expect(repeatSync.body.results[0].duplicateEvent).toBe(true);
  });

  it('T9 & T11: rotate key allows old ticket; revoke retired key rejects old ticket with KEY_REVOKED', async () => {
    const created = await createTicket();
    const oldKid = created.body.kid;

    // Cannot revoke ACTIVE key
    const revokeActive = await request(app)
      .post(`/api/v1/admin/keys/${oldKid}/revoke`)
      .set('Authorization', `Bearer ${securityToken}`);
    expect(revokeActive.status).toBe(409);

    // Rotate key
    const rotate = await request(app)
      .post('/api/v1/admin/keys/rotate')
      .set('Authorization', `Bearer ${securityToken}`);
    expect(rotate.status).toBe(201);
    expect(rotate.body.kid).not.toBe(oldKid);

    // Old ticket still verifies as VALID
    const v1 = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'ONBOARD-1',
        deviceTime: new Date().toISOString(),
      });
    expect(v1.body.result).toBe('VALID');

    // Revoke old key
    const revokeOld = await request(app)
      .post(`/api/v1/admin/keys/${oldKid}/revoke`)
      .set('Authorization', `Bearer ${securityToken}`);
    expect(revokeOld.status).toBe(200);

    // Old ticket now returns KEY_REVOKED
    const v2 = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'ONBOARD-1',
        deviceTime: new Date().toISOString(),
      });
    expect(v2.body.result).toBe('KEY_REVOKED');
  });

  it('T10: expired, early, random, and oversized QR return EXPIRED, NOT_YET_VALID, MALFORMED', async () => {
    const now = Date.now();
    const expired = await createTicket(
      operatorToken,
      validTicketBody({
        validFrom: new Date(now - 7200_000).toISOString(),
        validUntil: new Date(now - 3600_000).toISOString(),
      })
    );
    const early = await createTicket(
      operatorToken,
      validTicketBody({
        validFrom: new Date(now + 3600_000).toISOString(),
        validUntil: new Date(now + 7200_000).toISOString(),
      })
    );

    const scan = async (qr: string) =>
      request(app)
        .post('/api/v1/verify/online')
        .set('Authorization', `Bearer ${tteToken}`)
        .send({
          eventId: uuidv4(),
          deviceId: device1,
          qr,
          checkpointCode: 'NDLS-G1',
          deviceTime: new Date().toISOString(),
        });

    expect((await scan(expired.body.qr)).body.result).toBe('EXPIRED');
    expect((await scan(early.body.qr)).body.result).toBe('NOT_YET_VALID');
    expect((await scan('not-a-railguard-qr')).body.result).toBe('MALFORMED');
    expect((await scan('RG1.' + 'A'.repeat(997))).status).toBe(400); // >1000 chars rejected by schema
  });

  it('T12: database down returns 503 and never VALID', async () => {
    const created = await createTicket();
    repo.setSimulateDbError(true);

    const res = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });
    expect(res.status).toBe(503);
    expect(res.body.result).toBeUndefined();
    repo.setSimulateDbError(false);
  });

  it('T13: wrong role -> 403, missing/invalid token -> 401, blocked device -> 403', async () => {
    // TTE trying to create ticket -> 403
    const wrongRole = await createTicket(tteToken);
    expect(wrongRole.status).toBe(403);

    // Operator trying to list users -> 403
    const userList = await request(app)
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(userList.status).toBe(403);

    // Unauthenticated -> 401
    const unauth = await request(app).get('/api/v1/tickets');
    expect(unauth.status).toBe(401);

    // Blocked device -> 403
    await request(app)
      .patch(`/api/v1/admin/devices/${device1}`)
      .set('Authorization', `Bearer ${securityToken}`)
      .send({ status: 'BLOCKED' });

    const blockedRes = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: 'RG1.abc.def',
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });
    expect(blockedRes.status).toBe(403);
  });

  it('T14: idempotent ticket creation returns 200 on repeat, 409 on conflict', async () => {
    const idem = uuidv4();
    const body = validTicketBody();
    const first = await createTicket(operatorToken, body, idem);
    expect(first.status).toBe(201);

    const repeat = await createTicket(operatorToken, body, idem);
    expect(repeat.status).toBe(200);
    expect(repeat.body.ticketId).toBe(first.body.ticketId);

    const conflict = await createTicket(
      operatorToken,
      validTicketBody({ coach: 'B9' }),
      idem
    );
    expect(conflict.status).toBe(409);
  });

  it('T15: two simultaneous ENTRY scans -> exactly one VALID and one ALREADY_USED', async () => {
    const created = await createTicket();
    const nowIso = new Date().toISOString();

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/verify/online')
        .set('Authorization', `Bearer ${tteToken}`)
        .send({
          eventId: uuidv4(),
          deviceId: device1,
          qr: created.body.qr,
          checkpointCode: 'NDLS-G1',
          deviceTime: nowIso,
        }),
      request(app)
        .post('/api/v1/verify/online')
        .set('Authorization', `Bearer ${tteToken}`)
        .send({
          eventId: uuidv4(),
          deviceId: device2,
          qr: created.body.qr,
          checkpointCode: 'NDLS-G2',
          deviceTime: nowIso,
        }),
    ]);

    const results = [r1.body.result, r2.body.result].sort();
    expect(results).toEqual(['ALREADY_USED', 'VALID']);
  });

  it('T17 & T18: manual code lookup returns qrVerified: false; dashboard counts match DB', async () => {
    const created = await createTicket();
    const lookup = await request(app)
      .get(`/api/v1/verify/lookup?code=${created.body.verificationCode}`)
      .set('Authorization', `Bearer ${tteToken}`);
    expect(lookup.status).toBe(200);
    expect(lookup.body.items).toHaveLength(1);
    expect(lookup.body.items[0].qrVerified).toBe(false);

    // Perform 1 valid scan
    await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });

    const dash = await request(app)
      .get('/api/v1/admin/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dash.status).toBe(200);
    expect(dash.body.totalTickets).toBe(1);
    expect(dash.body.totalScans).toBe(1);
    expect(dash.body.validScans).toBe(1);
    expect(dash.body.invalidScans).toBe(0);
  });

  it('raises SUSPICIOUS_DEVICE alert on 5+ invalid scans in 1 minute and TICKET_NOT_FOUND critical alert', async () => {
    // 5 malformed scans in 1 minute
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post('/api/v1/verify/online')
        .set('Authorization', `Bearer ${tteToken}`)
        .send({
          eventId: uuidv4(),
          deviceId: device1,
          qr: 'invalid-qr',
          checkpointCode: 'NDLS-G1',
          deviceTime: new Date().toISOString(),
        });
    }

    // Signed with active key but no DB ticket -> TICKET_NOT_FOUND critical alert
    const activeKey = await repo.getActiveKey();
    expect(activeKey).not.toBeNull();
    const seed = decryptPrivateKey(
      {
        encryptedPrivateKey: activeKey!.encryptedPrivateKey!,
        iv: activeKey!.iv!,
        authTag: activeKey!.authTag!,
      },
      activeKey!.kid,
      MASTER_KEY
    );
    const nowSec = Math.floor(Date.now() / 1000);
    const ghostTicketId = uuidv4();
    const ghostSigned = signTicketPayload(
      {
        v: 1,
        kid: activeKey!.kid,
        tid: ghostTicketId,
        sn: 'RG99000001',
        pr: 'G*** U***',
        tr: '12018',
        src: 'DDN',
        dst: 'NDLS',
        jd: '2027-01-15',
        cls: '3A',
        ch: 'B2',
        st: '12',
        fare: 50000,
        iat: nowSec,
        nbf: nowSec - 60,
        exp: nowSec + 3600,
      },
      seed
    );
    const ghostRes = await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: ghostSigned.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });
    expect(ghostRes.status).toBe(200);
    expect(ghostRes.body.result).toBe('TICKET_NOT_FOUND');

    const alerts = await request(app)
      .get('/api/v1/admin/alerts')
      .set('Authorization', `Bearer ${securityToken}`);
    expect(alerts.status).toBe(200);
    expect(alerts.body.items.some((a: any) => a.type === 'SUSPICIOUS_DEVICE')).toBe(true);
    const critAlert = alerts.body.items.find((a: any) => a.type === 'TICKET_NOT_FOUND');
    expect(critAlert).toBeDefined();
    expect(critAlert.severity).toBe('CRITICAL');

    // Acknowledge and resolve alert
    const ack = await request(app)
      .patch(`/api/v1/admin/alerts/${critAlert.id}`)
      .set('Authorization', `Bearer ${securityToken}`)
      .send({ status: 'ACKNOWLEDGED' });
    expect(ack.status).toBe(200);
    expect(ack.body.status).toBe('ACKNOWLEDGED');

    const resolved = await request(app)
      .patch(`/api/v1/admin/alerts/${critAlert.id}`)
      .set('Authorization', `Bearer ${securityToken}`)
      .send({ status: 'RESOLVED' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.status).toBe('RESOLVED');
  });

  it('supports user management (SUPER_ADMIN) and verification history (SECURITY_ADMIN)', async () => {
    const newUser = await request(app)
      .post('/api/v1/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        email: 'newtte@railguard.dev',
        name: 'New TTE',
        role: 'TTE',
        temporaryPassword: 'TempPassword123!',
      });
    expect(newUser.status).toBe(201);

    const patched = await request(app)
      .patch(`/api/v1/admin/users/${newUser.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ active: false });
    expect(patched.status).toBe(200);
    expect(patched.body.active).toBe(false);

    const created = await createTicket();
    await request(app)
      .post('/api/v1/verify/online')
      .set('Authorization', `Bearer ${tteToken}`)
      .send({
        eventId: uuidv4(),
        deviceId: device1,
        qr: created.body.qr,
        checkpointCode: 'NDLS-G1',
        deviceTime: new Date().toISOString(),
      });

    const hist = await request(app)
      .get(`/api/v1/verification/history/${created.body.ticketId}`)
      .set('Authorization', `Bearer ${securityToken}`);
    expect(hist.status).toBe(200);
    expect(hist.body.total).toBe(1);
  });
});
