import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
  type App as FirebaseApp,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { OAuth2Client } from 'google-auth-library';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { sha256Hex, signRevocationList } from './crypto/ed25519';
import { decryptPrivateKey } from './crypto/keyVault';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from './crypto/totp';
import { Repository } from './db/repository';
import {
  authenticateJwt,
  requestIdMiddleware,
  requireRole,
  sendError,
} from './middleware/auth';
import { requestLoggerMiddleware } from './middleware/requestLogger';
import { maskPassengerName } from './services/masking';
import { generateTicketPdf, PdfFormat } from './services/pdfService';
import { evaluateAndRecordScan } from './services/verificationService';
import { AlertStatus, Role, TicketWithSignature } from './types';

export interface GoogleTokenIdentity {
  email: string;
  emailVerified: boolean;
  name?: string;
}

export interface AppConfig {
  nodeEnv?: string;
  jwtSecret: string;
  keyEncryptionKey: Buffer;
  corsOrigins: string[];
  rateLimitDisable?: boolean;
  googleClientId?: string;
  verifyGoogleIdToken?: (idToken: string, audience: string) => Promise<GoogleTokenIdentity>;
  firebaseProjectId?: string;
  firebaseServiceAccountJson?: string;
  verifyFirebaseIdToken?: (idToken: string) => Promise<GoogleTokenIdentity>;
}

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  totpCode: z.string().min(6).max(8).optional(),
});

const GoogleLoginSchema = z.object({
  idToken: z.string().min(20),
  totpCode: z.string().min(6).max(8).optional(),
});

const RegisterSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  password: z.string().min(10).max(128),
  requestedRole: z.enum(['TTE', 'OPERATOR', 'SECURITY_ADMIN']).default('TTE'),
});

const EnableMfaSchema = z.object({
  totpCode: z.string().min(6).max(8),
});

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(10).max(128),
});

const TicketInputSchema = z
  .object({
    passengerName: z.string().min(1).max(120),
    bookingRef: z.string().min(1).max(64),
    trainNo: z.string().min(1).max(20),
    trainName: z.string().min(1).max(100),
    source: z.string().min(2).max(10),
    destination: z.string().min(2).max(10),
    journeyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    travelClass: z.string().min(1).max(20),
    coach: z.string().min(1).max(20),
    seat: z.string().max(20).optional().default(''),
    farePaise: z.number().int().min(0),
    validFrom: z.string().datetime({ offset: true }).or(z.string().datetime()),
    validUntil: z.string().datetime({ offset: true }).or(z.string().datetime()),
  })
  .refine((d) => d.source.toUpperCase() !== d.destination.toUpperCase(), {
    message: 'source and destination must differ',
    path: ['destination'],
  })
  .refine((d) => new Date(d.validUntil).getTime() > new Date(d.validFrom).getTime(), {
    message: 'validUntil must be after validFrom',
    path: ['validUntil'],
  });

const CancelSchema = z.object({
  reason: z.string().min(3).max(500),
});

const ScanEventSchema = z.object({
  eventId: z.string().uuid(),
  deviceId: z.string().uuid(),
  qr: z.string().min(1).max(1000),
  checkpointCode: z.string().min(1).max(50),
  trainNo: z.string().max(20).optional(),
  deviceTime: z.string().datetime({ offset: true }).or(z.string().datetime()),
  offlineResult: z.string().optional(),
});

const SyncBatchSchema = z.object({
  batchId: z.string().uuid(),
  deviceId: z.string().uuid(),
  events: z.array(ScanEventSchema).max(100),
});

const RegisterDeviceSchema = z.object({
  deviceId: z.string().uuid(),
  label: z.string().min(1).max(100),
  appVersion: z.string().max(40).optional(),
});

const UpdateAlertSchema = z.object({
  status: z.enum(['ACKNOWLEDGED', 'RESOLVED']),
});

const UpdateDeviceSchema = z.object({
  status: z.enum(['APPROVED', 'BLOCKED']),
});

const RoleSchema = z.enum(['SUPER_ADMIN', 'OPERATOR', 'TTE', 'SECURITY_ADMIN']);

const CreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(100),
  role: RoleSchema,
  temporaryPassword: z.string().min(10).max(128),
});

const UpdateUserSchema = z.object({
  role: RoleSchema.optional(),
  active: z.boolean().optional(),
});

function formatTicketResponse(item: TicketWithSignature) {
  const { ticket, sig } = item;
  const payloadB64 = Buffer.from(sig.payload, 'utf8').toString('base64url');
  const qr = `RG1.${payloadB64}.${sig.signature}`;
  return {
    ticketId: ticket.id,
    serialNo: ticket.serialNo,
    status: ticket.status,
    passengerRef: ticket.passengerRef,
    bookingRef: ticket.bookingRef,
    trainNo: ticket.trainNo,
    trainName: ticket.trainName,
    source: ticket.sourceCode,
    destination: ticket.destinationCode,
    journeyDate: ticket.journeyDate,
    travelClass: ticket.travelClass,
    coach: ticket.coach,
    seat: ticket.seat,
    farePaise: ticket.farePaise,
    validFrom: ticket.validFrom,
    validUntil: ticket.validUntil,
    verificationCode: sig.verificationCode,
    kid: sig.kid,
    qr,
    issuedAt: ticket.issuedAt,
    cancelledAt: ticket.cancelledAt,
    cancelReason: ticket.cancelReason,
  };
}

export function createApp(repo: Repository, config: AppConfig) {
  const app = express();
  const isProd = (config.nodeEnv ?? process.env.NODE_ENV) === 'production';

  app.set('trust proxy', 1);
  app.use(
    helmet({
      hsts: isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
    })
  );
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestIdMiddleware);
  app.use(requestLoggerMiddleware);

  const loginLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => Boolean(config.rateLimitDisable),
    handler: (req, res) => {
      sendError(res, req, 429, 'RATE_LIMITED', 'Too many login attempts');
    },
  });

  const verifyLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const devId = req.body && typeof req.body.deviceId === 'string' ? req.body.deviceId : '';
      return devId || req.ip || 'unknown';
    },
    skip: () => Boolean(config.rateLimitDisable),
    handler: (req, res) => {
      sendError(res, req, 429, 'RATE_LIMITED', 'Verification rate limit exceeded');
    },
  });

  const auth = authenticateJwt(config.jwtSecret, repo);
  const router = express.Router();

  // Health
  router.get('/health', async (req, res) => {
    const start = process.hrtime.bigint();
    try {
      await repo.healthCheck();
      const dbLatencyMs =
        Math.round((Number(process.hrtime.bigint() - start) / 1_000_000) * 100) / 100;
      res.status(200).json({
        status: 'ok',
        db: 'ok',
        dbLatencyMs,
        uptimeSeconds: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
      });
    } catch {
      sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database unavailable');
    }
  });

  function issueAuthSession(user: {
    id: string;
    email: string;
    name: string;
    role: Role;
    mfaEnabled?: boolean;
    mustChangePassword?: boolean;
  }) {
    const accessToken = jwt.sign(
      { sub: user.id, email: user.email, role: user.role, type: 'access' },
      config.jwtSecret,
      { algorithm: 'HS256', expiresIn: '12h' }
    );
    const refreshToken = jwt.sign(
      { sub: user.id, email: user.email, role: user.role, type: 'refresh' },
      config.jwtSecret,
      { algorithm: 'HS256', expiresIn: '7d' }
    );
    return {
      accessToken,
      refreshToken,
      role: user.role,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        mfaEnabled: Boolean(user.mfaEnabled),
        mustChangePassword: Boolean(user.mustChangePassword),
      },
    };
  }

  const googleOAuthClient = config.googleClientId ? new OAuth2Client(config.googleClientId) : null;
  const verifyGoogleToken =
    config.verifyGoogleIdToken ??
    (async (idToken: string, audience: string): Promise<GoogleTokenIdentity> => {
      if (!googleOAuthClient) {
        throw new Error('GOOGLE_AUTH_NOT_CONFIGURED');
      }
      const ticket = await googleOAuthClient.verifyIdToken({ idToken, audience });
      const payload = ticket.getPayload();
      if (!payload?.email) {
        throw new Error('INVALID_GOOGLE_TOKEN');
      }
      return {
        email: payload.email,
        emailVerified: Boolean(payload.email_verified),
        name: payload.name,
      };
    });

  let firebaseApp: FirebaseApp | null = null;
  if (config.firebaseProjectId || config.firebaseServiceAccountJson) {
    const appName = `railguard-${config.firebaseProjectId || 'default'}`;
    const existingApp = getApps().find((a) => a.name === appName);
    if (existingApp) {
      firebaseApp = existingApp;
    } else if (config.firebaseServiceAccountJson) {
      const parsedCred = JSON.parse(config.firebaseServiceAccountJson) as ServiceAccount;
      firebaseApp = initializeApp(
        {
          credential: cert(parsedCred),
          projectId: config.firebaseProjectId || parsedCred.projectId,
        },
        appName
      );
    } else {
      firebaseApp = initializeApp(
        {
          credential: applicationDefault(),
          projectId: config.firebaseProjectId,
        },
        appName
      );
    }
  }

  const verifyFirebaseToken =
    config.verifyFirebaseIdToken ??
    (async (idToken: string): Promise<GoogleTokenIdentity> => {
      if (!firebaseApp) {
        throw new Error('FIREBASE_AUTH_NOT_CONFIGURED');
      }
      const decoded = await getAuth(firebaseApp).verifyIdToken(idToken, true);
      if (!decoded.email) {
        throw new Error('INVALID_FIREBASE_TOKEN');
      }
      return {
        email: decoded.email,
        emailVerified: Boolean(decoded.email_verified),
        name: typeof decoded.name === 'string' ? decoded.name : undefined,
      };
    });

  async function completeFederatedLogin(
    req: Request,
    res: Response,
    identity: GoogleTokenIdentity,
    totpCode: string | undefined,
    provider: 'GOOGLE' | 'FIREBASE'
  ): Promise<void> {
    if (!identity.emailVerified) {
      sendError(res, req, 401, `INVALID_${provider}_TOKEN`, `${provider} account email is not verified`);
      return;
    }

    const existing = await repo.findUserByEmail(identity.email);
    if (!existing) {
      const randomPasswordHash = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10);
      const created = await repo.createUser({
        email: identity.email,
        name: identity.name?.trim() || identity.email.split('@')[0] || 'RailGuard Staff',
        role: 'TTE',
        passwordHash: randomPasswordHash,
        active: false,
      });
      await repo.appendAuditLog(created.id, `USER_REGISTERED_${provider}`, created.id, {
        email: created.email,
        requestedRole: created.role,
      });
      sendError(
        res,
        req,
        403,
        'ACCOUNT_PENDING',
        `${provider === 'GOOGLE' ? 'Google' : 'Firebase'} account registered. A Super Admin must approve your account before login.`
      );
      return;
    }

    if (!existing.active) {
      sendError(res, req, 403, 'ACCOUNT_PENDING', 'Account is pending administrator approval');
      return;
    }

    if (existing.mfaEnabled) {
      if (!totpCode) {
        sendError(res, req, 403, 'MFA_REQUIRED', 'TOTP code required');
        return;
      }
      if (!existing.mfaSecret || !verifyTotpCode(existing.mfaSecret, totpCode)) {
        sendError(res, req, 401, 'INVALID_TOTP', 'Invalid TOTP code');
        return;
      }
    }

    await repo.appendAuditLog(existing.id, `USER_LOGIN_${provider}`, existing.id, { email: existing.email });
    res.status(200).json(issueAuthSession(existing));
  }

  // Auth
  router.post('/auth/login', loginLimiter, async (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid input');
      return;
    }

    try {
      const user = await repo.findUserByEmail(parsed.data.email);
      if (!user || !bcrypt.compareSync(parsed.data.password, user.passwordHash)) {
        sendError(res, req, 401, 'INVALID_CREDENTIALS', 'Invalid email or password');
        return;
      }

      if (!user.active) {
        sendError(res, req, 403, 'ACCOUNT_PENDING', 'Account is pending administrator approval');
        return;
      }

      if (user.mfaEnabled) {
        if (!parsed.data.totpCode) {
          sendError(res, req, 403, 'MFA_REQUIRED', 'TOTP code required');
          return;
        }
        if (!user.mfaSecret || !verifyTotpCode(user.mfaSecret, parsed.data.totpCode)) {
          sendError(res, req, 401, 'INVALID_TOTP', 'Invalid TOTP code');
          return;
        }
      }

      await repo.appendAuditLog(user.id, 'USER_LOGIN', user.id, { email: user.email });
      res.status(200).json(issueAuthSession(user));
    } catch {
      sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Authentication service unavailable');
    }
  });

  router.post('/auth/google', loginLimiter, async (req, res) => {
    const parsed = GoogleLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid Google token');
      return;
    }

    const audience = config.googleClientId ?? '';
    if (!audience && !config.verifyGoogleIdToken) {
      sendError(res, req, 503, 'GOOGLE_AUTH_NOT_CONFIGURED', 'Google Sign-In is not configured on this server');
      return;
    }

    let identity: GoogleTokenIdentity;
    try {
      identity = await verifyGoogleToken(parsed.data.idToken, audience);
    } catch {
      sendError(res, req, 401, 'INVALID_GOOGLE_TOKEN', 'Invalid or expired Google credential');
      return;
    }

    try {
      await completeFederatedLogin(req, res, identity, parsed.data.totpCode, 'GOOGLE');
    } catch {
      sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Google authentication service unavailable');
    }
  });

  router.post('/auth/firebase', loginLimiter, async (req, res) => {
    const parsed = GoogleLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid Firebase token');
      return;
    }

    if (!firebaseApp && !config.verifyFirebaseIdToken) {
      sendError(res, req, 503, 'FIREBASE_AUTH_NOT_CONFIGURED', 'Firebase Auth is not configured on this server');
      return;
    }

    let identity: GoogleTokenIdentity;
    try {
      identity = await verifyFirebaseToken(parsed.data.idToken);
    } catch {
      sendError(res, req, 401, 'INVALID_FIREBASE_TOKEN', 'Invalid or expired Firebase credential');
      return;
    }

    try {
      await completeFederatedLogin(req, res, identity, parsed.data.totpCode, 'FIREBASE');
    } catch {
      sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Firebase authentication service unavailable');
    }
  });

  router.post('/auth/register', loginLimiter, async (req, res) => {
    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid registration input');
      return;
    }

    try {
      const passwordHash = bcrypt.hashSync(parsed.data.password, 10);
      const created = await repo.createUser({
        name: parsed.data.name,
        email: parsed.data.email,
        role: parsed.data.requestedRole,
        passwordHash,
        active: false,
      });

      await repo.appendAuditLog(created.id, 'USER_REGISTERED', created.id, {
        email: created.email,
        requestedRole: created.role,
      });

      res.status(201).json({
        id: created.id,
        email: created.email,
        name: created.name,
        role: created.role,
        active: created.active,
        message: 'Registration submitted. A Super Admin must approve your account before login.',
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '';
      const pgCode = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (message === 'EMAIL_EXISTS' || pgCode === '23505') {
        sendError(res, req, 409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
        return;
      }
      sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Registration service unavailable');
    }
  });

  router.post('/auth/mfa/setup', auth, async (req, res) => {
    const existingUser = await repo.findUserById(req.user!.id);
    if (!existingUser) {
      sendError(res, req, 404, 'NOT_FOUND', 'User not found');
      return;
    }
    if (existingUser.mfaEnabled) {
      sendError(res, req, 409, 'MFA_ALREADY_ENABLED', 'MFA is already enabled on this account');
      return;
    }
    const secret = generateTotpSecret();
    const updated = await repo.updateUserMfa(req.user!.id, { mfaSecret: secret });
    if (!updated) {
      sendError(res, req, 404, 'NOT_FOUND', 'User not found');
      return;
    }
    const otpauthUri = buildOtpAuthUri({
      secret,
      accountName: req.user!.email,
      issuer: 'RailGuard',
    });
    res.status(200).json({ secret, otpauthUri });
  });

  router.post('/auth/mfa/enable', auth, async (req, res) => {
    const parsed = EnableMfaSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid TOTP code');
      return;
    }
    const user = await repo.findUserById(req.user!.id);
    if (!user || !user.mfaSecret) {
      sendError(res, req, 400, 'MFA_NOT_SETUP', 'MFA setup must be initiated first');
      return;
    }
    if (!verifyTotpCode(user.mfaSecret, parsed.data.totpCode)) {
      sendError(res, req, 401, 'INVALID_TOTP', 'Invalid TOTP code');
      return;
    }
    await repo.updateUserMfa(user.id, { mfaEnabled: true });
    await repo.appendAuditLog(user.id, 'MFA_ENABLED', user.id, { email: user.email });
    res.status(200).json({ mfaEnabled: true });
  });

  router.post('/auth/password/change', auth, async (req, res) => {
    const parsed = ChangePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid password input');
      return;
    }
    const user = await repo.findUserById(req.user!.id);
    if (!user || !bcrypt.compareSync(parsed.data.currentPassword, user.passwordHash)) {
      sendError(res, req, 401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
      return;
    }
    const newHash = bcrypt.hashSync(parsed.data.newPassword, 10);
    await repo.updateUserPassword(user.id, newHash, false);
    await repo.appendAuditLog(user.id, 'PASSWORD_CHANGED', user.id, { email: user.email });
    res.status(200).json({ ok: true, mustChangePassword: false });
  });

  // Checkpoints
  router.get('/checkpoints', auth, async (_req, res) => {
    const items = await repo.listCheckpoints();
    res.status(200).json({ items });
  });

  // Tickets
  router.get('/tickets', auth, requireRole('OPERATOR', 'SUPER_ADMIN'), async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const page = Math.max(1, Number(req.query.page ?? 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20) || 20));
    const result = await repo.searchTickets(q, page, limit);
    res.status(200).json({
      items: result.items.map(formatTicketResponse),
      total: result.total,
    });
  });

  router.post('/tickets', auth, requireRole('OPERATOR', 'SUPER_ADMIN'), async (req, res) => {
    const idempotencyKey = req.header('Idempotency-Key');
    if (!idempotencyKey || !z.string().uuid().safeParse(idempotencyKey).success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', 'Valid UUID Idempotency-Key header is required');
      return;
    }

    const parsed = TicketInputSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(
        res,
        req,
        400,
        'VALIDATION_ERROR',
        parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
      );
      return;
    }

    const d = parsed.data;
    const passengerRef = maskPassengerName(d.passengerName);
    const requestHash = sha256Hex(Buffer.from(JSON.stringify(d), 'utf8'));

    try {
      const outcome = await repo.createTicket({
        passengerRef,
        bookingRef: d.bookingRef,
        trainNo: d.trainNo,
        trainName: d.trainName,
        sourceCode: d.source.toUpperCase(),
        destinationCode: d.destination.toUpperCase(),
        journeyDate: d.journeyDate,
        travelClass: d.travelClass,
        coach: d.coach,
        seat: d.seat,
        farePaise: d.farePaise,
        validFrom: new Date(d.validFrom).toISOString(),
        validUntil: new Date(d.validUntil).toISOString(),
        createdBy: req.user!.id,
        idempotencyKey,
        requestHash,
      });

      if (outcome.status === 'conflict') {
        sendError(res, req, 409, 'IDEMPOTENCY_CONFLICT', 'Idempotency-Key reused with different body');
        return;
      }

      const statusCode = outcome.status === 'created' ? 201 : 200;
      res.status(statusCode).json(formatTicketResponse(outcome.data!));
    } catch (err) {
      sendError(res, req, 400, 'TICKET_CREATION_FAILED', (err as Error).message);
    }
  });

  router.get('/tickets/:ticketId', auth, requireRole('OPERATOR', 'SUPER_ADMIN'), async (req, res) => {
    const idCheck = z.string().uuid().safeParse(req.params.ticketId);
    if (!idCheck.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid ticketId');
      return;
    }
    const found = await repo.getTicketById(idCheck.data);
    if (!found) {
      sendError(res, req, 404, 'NOT_FOUND', 'Ticket not found');
      return;
    }
    res.status(200).json(formatTicketResponse(found));
  });

  router.get(
    '/tickets/:ticketId/pdf',
    auth,
    requireRole('OPERATOR', 'SUPER_ADMIN'),
    async (req, res) => {
      const idCheck = z.string().uuid().safeParse(req.params.ticketId);
      if (!idCheck.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid ticketId');
        return;
      }
      const formatParam = req.query.format === 'thermal80' ? 'thermal80' : 'a4';
      const found = await repo.getTicketById(idCheck.data);
      if (!found) {
        sendError(res, req, 404, 'NOT_FOUND', 'Ticket not found');
        return;
      }
      const formatted = formatTicketResponse(found);
      const pdfBuffer = await generateTicketPdf(found, formatted.qr, formatParam as PdfFormat);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${found.ticket.serialNo}-${formatParam}.pdf"`
      );
      res.status(200).send(pdfBuffer);
    }
  );

  router.post(
    '/tickets/:ticketId/cancel',
    auth,
    requireRole('OPERATOR', 'SUPER_ADMIN'),
    async (req, res) => {
      const idCheck = z.string().uuid().safeParse(req.params.ticketId);
      if (!idCheck.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid ticketId');
        return;
      }
      const bodyCheck = CancelSchema.safeParse(req.body);
      if (!bodyCheck.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'Cancellation reason (min 3 chars) required');
        return;
      }

      const result = await repo.cancelTicket(idCheck.data, bodyCheck.data.reason, req.user!.id);
      if (!result.ok) {
        if (result.code === 'NOT_FOUND') {
          sendError(res, req, 404, 'NOT_FOUND', 'Ticket not found');
          return;
        }
        sendError(res, req, 409, 'ALREADY_CANCELLED', 'Ticket is already cancelled');
        return;
      }

      res.status(200).json({
        ticketId: result.ticket.id,
        status: result.ticket.status,
        cancelledAt: result.ticket.cancelledAt,
        cancelReason: result.ticket.cancelReason,
      });
    }
  );

  // Verification
  router.post(
    '/verify/online',
    auth,
    requireRole('TTE', 'SECURITY_ADMIN', 'SUPER_ADMIN'),
    verifyLimiter,
    async (req, res) => {
      const parsed = ScanEventSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid scan');
        return;
      }

      try {
        const device = await repo.getDevice(parsed.data.deviceId);
        if (!device) {
          sendError(res, req, 403, 'DEVICE_NOT_REGISTERED', 'Device must be registered first');
          return;
        }
        if (device.status === 'BLOCKED') {
          sendError(res, req, 403, 'DEVICE_BLOCKED', 'Device is blocked');
          return;
        }
        if (req.user!.role === 'TTE' && device.userId !== req.user!.id) {
          sendError(res, req, 403, 'DEVICE_OWNERSHIP_MISMATCH', 'Device belongs to another user');
          return;
        }

        const result = await evaluateAndRecordScan(repo, {
          ...parsed.data,
          userId: req.user!.id,
          mode: 'ONLINE',
        });
        res.status(200).json(result);
      } catch (err) {
        const msg = (err as Error).message;
        if (msg.startsWith('UNKNOWN_CHECKPOINT:')) {
          sendError(res, req, 400, 'UNKNOWN_CHECKPOINT', 'Unknown checkpointCode');
          return;
        }
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Verification unavailable');
      }
    }
  );

  router.get(
    '/verify/lookup',
    auth,
    requireRole('TTE', 'SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const code = typeof req.query.code === 'string' ? req.query.code.toUpperCase() : '';
      if (!/^[A-Z2-7]{10}$/.test(code)) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'code must be 10 base32 characters');
        return;
      }
      const matches = await repo.lookupTicketsByVerificationCode(code);
      res.status(200).json({
        items: matches.map((m) => ({
          ...formatTicketResponse(m),
          qrVerified: false,
        })),
      });
    }
  );

  router.post(
    '/verify/sync',
    auth,
    requireRole('TTE', 'SECURITY_ADMIN', 'SUPER_ADMIN'),
    verifyLimiter,
    async (req, res) => {
      const parsed = SyncBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid batch');
        return;
      }

      if (parsed.data.events.some((ev) => ev.deviceId !== parsed.data.deviceId)) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'All sync events must match batch deviceId');
        return;
      }

      try {
        const device = await repo.getDevice(parsed.data.deviceId);
        if (!device) {
          sendError(res, req, 403, 'DEVICE_NOT_REGISTERED', 'Device must be registered first');
          return;
        }
        if (device.status === 'BLOCKED') {
          sendError(res, req, 403, 'DEVICE_BLOCKED', 'Device is blocked');
          return;
        }
        if (req.user!.role === 'TTE' && device.userId !== req.user!.id) {
          sendError(res, req, 403, 'DEVICE_OWNERSHIP_MISMATCH', 'Device belongs to another user');
          return;
        }

        const results = [];
        let accepted = 0;
        let duplicates = 0;
        let rejected = 0;

        for (const ev of parsed.data.events) {
          const outcome = await evaluateAndRecordScan(repo, {
            ...ev,
            deviceId: ev.deviceId || parsed.data.deviceId,
            userId: req.user!.id,
            mode: 'OFFLINE',
          });
          results.push(outcome);
          if (outcome.duplicateEvent) {
            duplicates++;
          } else if (['VALID', 'RECHECK', 'OFFLINE_VERIFIED'].includes(outcome.result)) {
            accepted++;
          } else {
            rejected++;
          }
        }

        await repo.recordSyncBatch({
          batchId: parsed.data.batchId,
          deviceId: parsed.data.deviceId,
          received: parsed.data.events.length,
          accepted,
          duplicates,
          rejected,
          createdAt: new Date().toISOString(),
        });

        res.status(200).json({ results });
      } catch {
        sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Sync unavailable');
      }
    }
  );

  router.get(
    '/verification/history/:ticketId',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const idCheck = z.string().uuid().safeParse(req.params.ticketId);
      if (!idCheck.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid ticketId');
        return;
      }
      const page = Math.max(1, Number(req.query.page ?? 1) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20) || 20));
      const history = await repo.listVerificationHistory(idCheck.data, page, limit);
      res.status(200).json(history);
    }
  );

  // Keys & Revocations
  router.get('/keys/public', auth, async (_req, res) => {
    const keys = await repo.listKeys();
    res.status(200).json({
      items: keys.map((k) => ({
        kid: k.kid,
        algorithm: k.algorithm,
        publicKey: k.publicKey,
        status: k.status,
      })),
    });
  });

  router.get('/revocations', auth, async (req, res) => {
    const activeKey = await repo.getActiveKey();
    if (!activeKey || !activeKey.encryptedPrivateKey || !activeKey.iv || !activeKey.authTag) {
      sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'No active signing key');
      return;
    }

    const seed = decryptPrivateKey(
      {
        encryptedPrivateKey: activeKey.encryptedPrivateKey,
        iv: activeKey.iv,
        authTag: activeKey.authTag,
      },
      activeKey.kid,
      config.keyEncryptionKey
    );

    const nowIso = new Date().toISOString();
    const cancelled = await repo.getUnexpiredCancelledTicketIds(nowIso);
    const revokedKids = await repo.getRevokedKids();

    const signed = signRevocationList(
      {
        typ: 'RGREV',
        iat: Math.floor(Date.now() / 1000),
        kid: activeKey.kid,
        cancelled,
        revokedKids,
      },
      seed
    );

    res.status(200).json({
      payload: signed.payloadB64,
      signature: signed.signatureB64,
      token: signed.token,
    });
  });

  // Devices
  router.post('/devices/register', auth, async (req, res) => {
    const parsed = RegisterDeviceSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid device');
      return;
    }
    const dev = await repo.registerDevice({
      deviceId: parsed.data.deviceId,
      userId: req.user!.id,
      label: parsed.data.label,
      appVersion: parsed.data.appVersion,
    });
    res.status(201).json(dev);
  });

  // Admin
  router.get(
    '/admin/dashboard',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (_req, res) => {
      const stats = await repo.getDashboardStats();
      res.status(200).json(stats);
    }
  );

  router.get(
    '/admin/alerts',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const page = Math.max(1, Number(req.query.page ?? 1) || 1);
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20) || 20));
      const status =
        typeof req.query.status === 'string' &&
        ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'].includes(req.query.status)
          ? (req.query.status as AlertStatus)
          : undefined;
      const result = await repo.listAlerts(page, limit, status);
      res.status(200).json(result);
    }
  );

  router.patch(
    '/admin/alerts/:id',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const idCheck = z.string().uuid().safeParse(req.params.id);
      if (!idCheck.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid alert id');
        return;
      }
      const parsed = UpdateAlertSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid alert status');
        return;
      }
      const updated = await repo.updateAlertStatus(idCheck.data, parsed.data.status, req.user!.id);
      if (!updated) {
        sendError(res, req, 404, 'NOT_FOUND', 'Alert not found');
        return;
      }
      res.status(200).json(updated);
    }
  );

  router.get(
    '/admin/devices',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (_req, res) => {
      const items = await repo.listDevices();
      res.status(200).json({ items });
    }
  );

  router.patch(
    '/admin/devices/:id',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const idCheck = z.string().uuid().safeParse(req.params.id);
      if (!idCheck.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid device id');
        return;
      }
      const parsed = UpdateDeviceSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid device status');
        return;
      }
      const updated = await repo.updateDeviceStatus(idCheck.data, parsed.data.status, req.user!.id);
      if (!updated) {
        sendError(res, req, 404, 'NOT_FOUND', 'Device not found');
        return;
      }
      res.status(200).json(updated);
    }
  );

  router.get(
    '/admin/keys',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (_req, res) => {
      const keys = await repo.listKeys();
      res.status(200).json({
        items: keys.map((k) => ({
          kid: k.kid,
          algorithm: k.algorithm,
          publicKey: k.publicKey,
          status: k.status,
          createdAt: k.createdAt,
          retiredAt: k.retiredAt,
          revokedAt: k.revokedAt,
        })),
      });
    }
  );

  router.post(
    '/admin/keys/rotate',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const created = await repo.rotateKey(req.user!.id);
      res.status(201).json({
        kid: created.kid,
        algorithm: created.algorithm,
        publicKey: created.publicKey,
        status: created.status,
        createdAt: created.createdAt,
      });
    }
  );

  router.post(
    '/admin/keys/:kid/revoke',
    auth,
    requireRole('SECURITY_ADMIN', 'SUPER_ADMIN'),
    async (req, res) => {
      const result = await repo.revokeKey(req.params.kid, req.user!.id);
      if (!result.ok) {
        if (result.code === 'NOT_FOUND') {
          sendError(res, req, 404, 'NOT_FOUND', 'Key not found');
          return;
        }
        sendError(res, req, 409, 'KEY_IS_ACTIVE', 'Rotate active key before revoking');
        return;
      }
      res.status(200).json({
        kid: result.key.kid,
        status: result.key.status,
        revokedAt: result.key.revokedAt,
      });
    }
  );

  router.get('/admin/users', auth, requireRole('SUPER_ADMIN'), async (_req, res) => {
    const items = await repo.listUsers();
    res.status(200).json({ items });
  });

  router.post('/admin/users', auth, requireRole('SUPER_ADMIN'), async (req, res) => {
    const parsed = CreateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid user');
      return;
    }
    try {
      const passwordHash = bcrypt.hashSync(parsed.data.temporaryPassword, 10);
      const user = await repo.createUser({
        email: parsed.data.email,
        name: parsed.data.name,
        role: parsed.data.role as Role,
        passwordHash,
      });
      await repo.appendAuditLog(req.user!.id, 'USER_CREATED', user.id, {
        email: user.email,
        role: user.role,
      });
      res.status(201).json(user);
    } catch (err) {
      if ((err as Error).message === 'EMAIL_EXISTS') {
        sendError(res, req, 409, 'EMAIL_EXISTS', 'Email already exists');
        return;
      }
      sendError(res, req, 400, 'USER_CREATE_FAILED', (err as Error).message);
    }
  });

  router.patch('/admin/users/:id', auth, requireRole('SUPER_ADMIN'), async (req, res) => {
    const idCheck = z.string().uuid().safeParse(req.params.id);
    if (!idCheck.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid user id');
      return;
    }
    const parsed = UpdateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, req, 400, 'VALIDATION_ERROR', 'Invalid user update');
      return;
    }
    const updated = await repo.updateUser(idCheck.data, parsed.data);
    if (!updated) {
      sendError(res, req, 404, 'NOT_FOUND', 'User not found');
      return;
    }
    await repo.appendAuditLog(req.user!.id, 'USER_UPDATED', updated.id, parsed.data);
    res.status(200).json(updated);
  });

  app.use('/api/v1', router);

  // Global error handler
  app.use((err: Error, req: Request, res: Response, _next: NextFunction) => {
    sendError(res, req, 500, 'INTERNAL_ERROR', err.message || 'Internal server error');
  });

  return app;
}
