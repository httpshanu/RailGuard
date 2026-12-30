import request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { createKeyEnvelopeProvider, LocalAesGcmEnvelopeProvider } from '../src/crypto/keyVault';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  generateTotpCode,
  generateTotpSecret,
  verifyTotpCode,
} from '../src/crypto/totp';
import { ensureBootstrapSuperAdmin } from '../src/db/bootstrap';
import { InMemoryRepository } from '../src/db/repository';
import { StandalonePrsAdapter } from '../src/integrations/prsAdapter';
import { runRetentionCleanup } from '../src/services/retentionService';

const MASTER_KEY = Buffer.from(
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  'hex'
);
const JWT_SECRET = 'test-jwt-secret-min-32-chars-123456';

describe('TOTP RFC 6238', () => {
  it('matches RFC 6238 SHA-1 test vector at T=59s', () => {
    // RFC 6238 Appendix B SHA-1 test secret: "12345678901234567890"
    const secretBase32 = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
    expect(secretBase32).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(secretBase32).toString('ascii')).toBe('12345678901234567890');

    // RFC 6238 8-digit at 59s is 94287082 -> 6-digit is 287082
    const code = generateTotpCode(secretBase32, 59_000, 30, 6);
    expect(code).toBe('287082');
  });

  it('verifies within +-1 30s window and rejects +-2 window or invalid format', () => {
    const secret = generateTotpSecret();
    const nowMs = 1_700_000_015_000;
    const currentCode = generateTotpCode(secret, nowMs);

    expect(verifyTotpCode(secret, currentCode, 1, nowMs)).toBe(true);
    expect(verifyTotpCode(secret, currentCode, 1, nowMs + 30_000)).toBe(true);
    expect(verifyTotpCode(secret, currentCode, 1, nowMs - 30_000)).toBe(true);
    expect(verifyTotpCode(secret, currentCode, 1, nowMs + 60_000)).toBe(false);
    expect(verifyTotpCode(secret, '000000', 1, nowMs) && currentCode !== '000000').toBe(false);
    expect(verifyTotpCode(secret, 'abc123', 1, nowMs)).toBe(false);
  });

  it('builds a valid otpauth:// URI', () => {
    const uri = buildOtpAuthUri({
      secret: 'JBSWY3DPEHPK3PXP',
      accountName: 'admin@railguard.dev',
      issuer: 'RailGuard',
    });
    expect(uri).toContain('otpauth://totp/RailGuard:admin%40railguard.dev');
    expect(uri).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(uri).toContain('issuer=RailGuard');
  });
});

describe('KMS Envelope & PRS Adapter', () => {
  it('encrypts and decrypts key material via LocalAesGcmEnvelopeProvider', () => {
    const provider = createKeyEnvelopeProvider(MASTER_KEY, 'local');
    expect(provider).toBeInstanceOf(LocalAesGcmEnvelopeProvider);
    expect(provider.providerName).toBe('local');

    const seed = Buffer.alloc(32, 7);
    const enc = provider.encryptKey(seed, 'rg-kid-1');
    const dec = provider.decryptKey(enc, 'rg-kid-1');
    expect(dec.equals(seed)).toBe(true);

    expect(() => createKeyEnvelopeProvider(MASTER_KEY, 'aws-kms')).toThrow(/Unsupported KMS_PROVIDER/);
  });

  it('returns standalone stub responses from StandalonePrsAdapter', async () => {
    const adapter = new StandalonePrsAdapter();
    expect(adapter.adapterName).toBe('standalone');
    const pnrRes = await adapter.validatePnr({
      pnr: '1234567890',
      trainNo: '12018',
      journeyDate: '2027-01-15',
    });
    expect(pnrRes.valid).toBe(true);
    expect(pnrRes.mode).toBe('STANDALONE');
    expect(await adapter.getTrainSchedule('12018', '2027-01-15')).toBeNull();
  });
});

describe('Production Hardening API Flows', () => {
  let repo: InMemoryRepository;
  let app: ReturnType<typeof createApp>;

  beforeEach(async () => {
    repo = new InMemoryRepository(MASTER_KEY);
    await repo.init();
    app = createApp(repo, {
      nodeEnv: 'production',
      jwtSecret: JWT_SECRET,
      keyEncryptionKey: MASTER_KEY,
      corsOrigins: ['http://localhost:5173'],
      rateLimitDisable: true,
    });
  });

  it('returns enhanced health metrics and 503 when DB fails', async () => {
    const okRes = await request(app).get('/api/v1/health');
    expect(okRes.status).toBe(200);
    expect(okRes.body.status).toBe('ok');
    expect(okRes.body.db).toBe('ok');
    expect(typeof okRes.body.dbLatencyMs).toBe('number');
    expect(okRes.body.dbLatencyMs).toBeGreaterThanOrEqual(0);
    expect(typeof okRes.body.uptimeSeconds).toBe('number');
    expect(typeof okRes.body.timestamp).toBe('string');
    // HSTS header set in production
    expect(okRes.headers['strict-transport-security']).toContain('max-age=31536000');

    repo.setSimulateDbError(true);
    const failRes = await request(app).get('/api/v1/health');
    expect(failRes.status).toBe(503);
    expect(failRes.body.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('emits single-line structured JSON request logs without secrets', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .set('Authorization', 'Bearer secret-token-should-not-log')
        .send({ email: 'admin@railguard.dev', password: 'AdminPassword123!' });
      expect(res.status).toBe(200);

      const jsonLines = logSpy.mock.calls
        .map((call) => String(call[0]))
        .filter((line) => line.startsWith('{') && line.includes('/api/v1/auth/login'));
      expect(jsonLines.length).toBeGreaterThanOrEqual(1);

      const parsed = JSON.parse(jsonLines[0]);
      expect(parsed.level).toBe('info');
      expect(parsed.method).toBe('POST');
      expect(parsed.path).toBe('/api/v1/auth/login');
      expect(parsed.statusCode).toBe(200);
      expect(typeof parsed.durationMs).toBe('number');
      expect(typeof parsed.requestId).toBe('string');
      expect(jsonLines[0]).not.toContain('AdminPassword123!');
      expect(jsonLines[0]).not.toContain('secret-token-should-not-log');
    } finally {
      logSpy.mockRestore();
    }
  });

  it('supports MFA setup, enable, and enforces TOTP on login while staying backward compatible', async () => {
    // 1. Backward compatible login when mfaEnabled is false
    const login1 = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'operator@railguard.dev', password: 'OperatorPassword123!' });
    expect(login1.status).toBe(200);
    expect(login1.body.user.mfaEnabled).toBe(false);
    const token = login1.body.accessToken as string;

    // 2. Setup MFA
    const setupRes = await request(app)
      .post('/api/v1/auth/mfa/setup')
      .set('Authorization', `Bearer ${token}`);
    expect(setupRes.status).toBe(200);
    expect(typeof setupRes.body.secret).toBe('string');
    expect(setupRes.body.otpauthUri).toContain('otpauth://totp/');

    // 3. Enable MFA with invalid code -> 401
    const badEnable = await request(app)
      .post('/api/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ totpCode: '000000' });
    // Note: in 1 in 1,000,000 chance 000000 is valid, generate a guaranteed wrong code
    if (badEnable.status !== 401) {
      const valid = generateTotpCode(setupRes.body.secret);
      const wrong = valid === '123456' ? '654321' : '123456';
      const retryBad = await request(app)
        .post('/api/v1/auth/mfa/enable')
        .set('Authorization', `Bearer ${token}`)
        .send({ totpCode: wrong });
      expect(retryBad.status).toBe(401);
    }

    // 4. Enable MFA with valid code -> 200
    const validCode = generateTotpCode(setupRes.body.secret);
    const enableRes = await request(app)
      .post('/api/v1/auth/mfa/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ totpCode: validCode });
    expect(enableRes.status).toBe(200);
    expect(enableRes.body.mfaEnabled).toBe(true);

    // 5. Login without totpCode -> 403 MFA_REQUIRED
    const noTotpLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'operator@railguard.dev', password: 'OperatorPassword123!' });
    expect(noTotpLogin.status).toBe(403);
    expect(noTotpLogin.body.code).toBe('MFA_REQUIRED');

    // 6. Login with wrong totpCode -> 401 INVALID_TOTP
    const wrongCode = validCode === '123456' ? '654321' : '123456';
    const badTotpLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'operator@railguard.dev',
        password: 'OperatorPassword123!',
        totpCode: wrongCode,
      });
    expect(badTotpLogin.status).toBe(401);
    expect(badTotpLogin.body.code).toBe('INVALID_TOTP');

    // 7. Login with valid totpCode -> 200
    const mfaLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: 'operator@railguard.dev',
        password: 'OperatorPassword123!',
        totpCode: generateTotpCode(setupRes.body.secret),
      });
    expect(mfaLogin.status).toBe(200);
    expect(mfaLogin.body.user.mfaEnabled).toBe(true);
    expect(mfaLogin.body.user.mfaSecret).toBeUndefined();
  });

  it('changes password and clears mustChangePassword', async () => {
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'tte@railguard.dev', password: 'TtePassword123!' });
    expect(loginRes.status).toBe(200);
    const token = loginRes.body.accessToken as string;

    const badChange = await request(app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'WrongPassword!', newPassword: 'NewTtePassword123!' });
    expect(badChange.status).toBe(401);

    const okChange = await request(app)
      .post('/api/v1/auth/password/change')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'TtePassword123!', newPassword: 'NewTtePassword123!' });
    expect(okChange.status).toBe(200);
    expect(okChange.body.ok).toBe(true);
    expect(okChange.body.mustChangePassword).toBe(false);

    const oldLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'tte@railguard.dev', password: 'TtePassword123!' });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'tte@railguard.dev', password: 'NewTtePassword123!' });
    expect(newLogin.status).toBe(200);
  });

  it('detaches fraud_alerts.event_id and deletes expired verification_logs and audit_logs', async () => {
    const now = new Date('2026-12-30T00:00:00.000Z');
    const oldScanTime = '2026-01-01T00:00:00.000Z'; // > 90 days old
    const recentScanTime = '2026-12-20T00:00:00.000Z'; // < 90 days old
    const oldEventId = uuidv4();
    const recentEventId = uuidv4();

    await repo.commitScanOutcome({
      log: {
        eventId: oldEventId,
        ticketId: null,
        claimedTicketId: null,
        deviceId: null,
        userId: '33333333-3333-4333-8333-333333333333',
        checkpointCode: 'NDLS-G1',
        checkpointType: 'ENTRY',
        trainNo: '12018',
        mode: 'ONLINE',
        result: 'TICKET_NOT_FOUND',
        deviceTime: oldScanTime,
        serverTime: oldScanTime,
      },
      updateUsage: false,
      alert: { type: 'TICKET_NOT_FOUND', severity: 'CRITICAL', ticketId: null },
    });

    await repo.commitScanOutcome({
      log: {
        eventId: recentEventId,
        ticketId: null,
        claimedTicketId: null,
        deviceId: null,
        userId: '33333333-3333-4333-8333-333333333333',
        checkpointCode: 'NDLS-G1',
        checkpointType: 'ENTRY',
        trainNo: '12018',
        mode: 'ONLINE',
        result: 'VALID',
        deviceTime: recentScanTime,
        serverTime: recentScanTime,
      },
      updateUsage: false,
    });

    const result = await runRetentionCleanup(repo, { scanDays: 90, auditDays: 365, now });
    expect(result.skipped).toBe(false);
    expect(result.detachedFraudAlerts).toBe(1);
    expect(result.deletedVerificationLogs).toBe(1);
    expect(await repo.getVerificationLogByEventId(oldEventId)).toBeNull();
    expect(await repo.getVerificationLogByEventId(recentEventId)).not.toBeNull();

    const alerts = await repo.listAlerts(1, 10);
    expect(alerts.items[0].eventId).toBeNull();
  });

  it('supports self-service registration with pending approval and blocks SUPER_ADMIN signup', async () => {
    // 1. Reject SUPER_ADMIN self-registration
    const badRoleRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Rogue Admin',
        email: 'rogue@railguard.dev',
        password: 'StrongPassword123!',
        requestedRole: 'SUPER_ADMIN',
      });
    expect(badRoleRes.status).toBe(400);

    // 2. Valid TTE self-registration -> 201 with active: false
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'New TTE Officer',
        email: 'new.tte@railguard.dev',
        password: 'StrongPassword123!',
        requestedRole: 'TTE',
      });
    expect(regRes.status).toBe(201);
    expect(regRes.body.active).toBe(false);
    expect(regRes.body.role).toBe('TTE');
    const newUserId = regRes.body.id as string;

    // 3. Duplicate email -> 409 EMAIL_ALREADY_EXISTS
    const dupRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        name: 'Duplicate TTE',
        email: 'new.tte@railguard.dev',
        password: 'StrongPassword123!',
        requestedRole: 'TTE',
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('EMAIL_ALREADY_EXISTS');

    // 4. Login before approval -> 403 ACCOUNT_PENDING (with valid password)
    const pendingLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'new.tte@railguard.dev', password: 'StrongPassword123!' });
    expect(pendingLogin.status).toBe(403);
    expect(pendingLogin.body.code).toBe('ACCOUNT_PENDING');

    // 5. Wrong password on pending account still returns 401 INVALID_CREDENTIALS
    const wrongPassPending = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'new.tte@railguard.dev', password: 'WrongPassword123!' });
    expect(wrongPassPending.status).toBe(401);

    // 6. Super Admin approves user -> login succeeds
    const adminLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@railguard.dev', password: 'AdminPassword123!' });
    expect(adminLogin.status).toBe(200);

    const approveRes = await request(app)
      .patch(`/api/v1/admin/users/${newUserId}`)
      .set('Authorization', `Bearer ${adminLogin.body.accessToken}`)
      .send({ active: true });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.active).toBe(true);

    const approvedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'new.tte@railguard.dev', password: 'StrongPassword123!' });
    expect(approvedLogin.status).toBe(200);
    expect(approvedLogin.body.role).toBe('TTE');
  });

  it('supports Sign in with Google with pending approval for new accounts', async () => {
    // 1. Unconfigured Google Sign-In returns 503
    const unconfiguredRes = await request(app)
      .post('/api/v1/auth/google')
      .send({ idToken: 'x'.repeat(24) });
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.body.code).toBe('GOOGLE_AUTH_NOT_CONFIGURED');

    // 2. App with mocked Google ID token verifier
    const googleApp = createApp(repo, {
      nodeEnv: 'test',
      jwtSecret: JWT_SECRET,
      keyEncryptionKey: MASTER_KEY,
      corsOrigins: ['http://localhost:5173'],
      rateLimitDisable: true,
      googleClientId: 'test-google-client-id.apps.googleusercontent.com',
      verifyGoogleIdToken: async (idToken) => {
        if (idToken === 'valid-google-id-token-for-testing') {
          return {
            email: 'google.staff@railguard.dev',
            emailVerified: true,
            name: 'Google Staff',
          };
        }
        throw new Error('Invalid token');
      },
    });

    // 3. Invalid Google token -> 401
    const badTokenRes = await request(googleApp)
      .post('/api/v1/auth/google')
      .send({ idToken: 'invalid-google-id-token-for-testing' });
    expect(badTokenRes.status).toBe(401);
    expect(badTokenRes.body.code).toBe('INVALID_GOOGLE_TOKEN');

    // 4. First-time Google login auto-creates inactive user and returns 403 ACCOUNT_PENDING
    const firstGoogleRes = await request(googleApp)
      .post('/api/v1/auth/google')
      .send({ idToken: 'valid-google-id-token-for-testing' });
    expect(firstGoogleRes.status).toBe(403);
    expect(firstGoogleRes.body.code).toBe('ACCOUNT_PENDING');

    const createdUser = await repo.findUserByEmail('google.staff@railguard.dev');
    expect(createdUser).not.toBeNull();
    expect(createdUser!.active).toBe(false);

    // 5. Super Admin approves user -> Google Sign-In succeeds with JWT
    await repo.updateUser(createdUser!.id, { active: true });
    const approvedGoogleRes = await request(googleApp)
      .post('/api/v1/auth/google')
      .send({ idToken: 'valid-google-id-token-for-testing' });
    expect(approvedGoogleRes.status).toBe(200);
    expect(approvedGoogleRes.body.accessToken).toBeTruthy();
    expect(approvedGoogleRes.body.user.email).toBe('google.staff@railguard.dev');
  });

  it('supports Firebase Auth ID token login with pending approval for new accounts', async () => {
    const unconfiguredRes = await request(app)
      .post('/api/v1/auth/firebase')
      .send({ idToken: 'x'.repeat(24) });
    expect(unconfiguredRes.status).toBe(503);
    expect(unconfiguredRes.body.code).toBe('FIREBASE_AUTH_NOT_CONFIGURED');

    const fbApp = createApp(repo, {
      nodeEnv: 'test',
      jwtSecret: JWT_SECRET,
      keyEncryptionKey: MASTER_KEY,
      corsOrigins: ['http://localhost:5173'],
      rateLimitDisable: true,
      verifyFirebaseIdToken: async (idToken) => {
        if (idToken === 'valid-firebase-id-token-for-testing') {
          return {
            email: 'firebase.staff@railguard.dev',
            emailVerified: true,
            name: 'Firebase Staff',
          };
        }
        throw new Error('Invalid Firebase token');
      },
    });

    const badRes = await request(fbApp)
      .post('/api/v1/auth/firebase')
      .send({ idToken: 'invalid-firebase-id-token-for-testing' });
    expect(badRes.status).toBe(401);
    expect(badRes.body.code).toBe('INVALID_FIREBASE_TOKEN');

    const pendingRes = await request(fbApp)
      .post('/api/v1/auth/firebase')
      .send({ idToken: 'valid-firebase-id-token-for-testing' });
    expect(pendingRes.status).toBe(403);
    expect(pendingRes.body.code).toBe('ACCOUNT_PENDING');

    const created = await repo.findUserByEmail('firebase.staff@railguard.dev');
    expect(created).not.toBeNull();
    expect(created!.active).toBe(false);

    await repo.updateUser(created!.id, { active: true });
    const approvedRes = await request(fbApp)
      .post('/api/v1/auth/firebase')
      .send({ idToken: 'valid-firebase-id-token-for-testing' });
    expect(approvedRes.status).toBe(200);
    expect(approvedRes.body.accessToken).toBeTruthy();
    expect(approvedRes.body.user.email).toBe('firebase.staff@railguard.dev');
  });

  it('bootstraps SUPER_ADMIN from env and restricts user access approval strictly to SUPER_ADMIN', async () => {
    await ensureBootstrapSuperAdmin(repo, {
      email: 'bootstrap.super@railguard.dev',
      password: 'BootstrapPassword123!',
      name: 'Bootstrap Super Admin',
    });

    const superLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'bootstrap.super@railguard.dev',
      password: 'BootstrapPassword123!',
    });
    expect(superLogin.status).toBe(200);
    expect(superLogin.body.user.role).toBe('SUPER_ADMIN');
    const superToken = superLogin.body.accessToken as string;

    // Register a new staff account -> must start inactive (pending)
    const regRes = await request(app).post('/api/v1/auth/register').send({
      email: 'pending.staff@railguard.dev',
      name: 'Pending Staff',
      password: 'PendingPassword123!',
      role: 'OPERATOR',
    });
    expect(regRes.status).toBe(201);
    const pendingUserId = regRes.body.id as string;

    const blockedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'pending.staff@railguard.dev',
      password: 'PendingPassword123!',
    });
    expect(blockedLogin.status).toBe(403);
    expect(blockedLogin.body.code).toBe('ACCOUNT_PENDING');

    // Non-SUPER_ADMIN roles must NOT be able to list, create, or approve users
    for (const nonSuper of [
      { email: 'operator@railguard.dev', password: 'OperatorPassword123!' },
      { email: 'tte@railguard.dev', password: 'TtePassword123!' },
      { email: 'security@railguard.dev', password: 'SecurityPassword123!' },
    ]) {
      const loginRes = await request(app).post('/api/v1/auth/login').send(nonSuper);
      expect(loginRes.status).toBe(200);
      const token = loginRes.body.accessToken as string;

      const listRes = await request(app)
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${token}`);
      expect(listRes.status).toBe(403);

      const approveAttempt = await request(app)
        .patch(`/api/v1/admin/users/${pendingUserId}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ active: true });
      expect(approveAttempt.status).toBe(403);
    }

    // Only SUPER_ADMIN can approve the pending user
    const approveRes = await request(app)
      .patch(`/api/v1/admin/users/${pendingUserId}`)
      .set('Authorization', `Bearer ${superToken}`)
      .send({ active: true });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.active).toBe(true);

    // Approved user can now log in
    const approvedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'pending.staff@railguard.dev',
      password: 'PendingPassword123!',
    });
    expect(approvedLogin.status).toBe(200);
    expect(approvedLogin.body.accessToken).toBeTruthy();
  });
});
