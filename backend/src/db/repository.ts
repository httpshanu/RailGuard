import bcrypt from 'bcryptjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { v4 as uuidv4 } from 'uuid';
import { generateEd25519KeyPair, signTicketPayload, TicketPayload } from '../crypto/ed25519';
import { decryptPrivateKey, encryptPrivateKey } from '../crypto/keyVault';
import {
  AlertSeverity,
  AlertStatus,
  AuditLogRecord,
  CheckpointRecord,
  CryptographicKeyRecord,
  DeviceStatus,
  FraudAlertRecord,
  RegisteredDeviceRecord,
  Role,
  ScanMode,
  ScanResult,
  SyncEventRecord,
  TicketRecord,
  TicketSignatureRecord,
  TicketUsageRecord,
  TicketWithSignature,
  UserRecord,
  VerificationLogRecord,
} from '../types';

export interface CreateTicketParams {
  passengerRef: string;
  bookingRef: string;
  trainNo: string;
  trainName: string;
  sourceCode: string;
  destinationCode: string;
  journeyDate: string;
  travelClass: string;
  coach: string;
  seat: string;
  farePaise: number;
  validFrom: string;
  validUntil: string;
  createdBy: string;
  idempotencyKey: string;
  requestHash: string;
}

export interface DashboardStats {
  totalTickets: number;
  activeTickets: number;
  cancelledTickets: number;
  totalScans: number;
  validScans: number;
  invalidScans: number;
  openAlerts: number;
  devicesTotal: number;
  devicesApproved: number;
  dailyScans: Array<{ date: string; total: number; valid: number; invalid: number }>;
}

export interface Repository {
  init(): Promise<void>;
  close(): Promise<void>;
  healthCheck(): Promise<void>;

  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  listUsers(): Promise<Omit<UserRecord, 'passwordHash'>[]>;
  createUser(input: {
    email: string;
    name: string;
    role: Role;
    passwordHash: string;
    active?: boolean;
  }): Promise<Omit<UserRecord, 'passwordHash'>>;
  updateUser(
    id: string,
    patch: { role?: Role; active?: boolean }
  ): Promise<Omit<UserRecord, 'passwordHash'> | null>;
  updateUserMfa(
    id: string,
    patch: { mfaSecret?: string | null; mfaEnabled?: boolean }
  ): Promise<boolean>;
  updateUserPassword(
    id: string,
    passwordHash: string,
    mustChangePassword?: boolean
  ): Promise<boolean>;

  listCheckpoints(): Promise<CheckpointRecord[]>;
  getCheckpoint(code: string): Promise<CheckpointRecord | null>;

  getActiveKey(): Promise<CryptographicKeyRecord | null>;
  getKeyByKid(kid: string): Promise<CryptographicKeyRecord | null>;
  listKeys(): Promise<CryptographicKeyRecord[]>;
  rotateKey(actorId: string): Promise<CryptographicKeyRecord>;
  revokeKey(
    kid: string,
    actorId: string
  ): Promise<
    { ok: true; key: CryptographicKeyRecord } | { ok: false; code: 'NOT_FOUND' | 'IS_ACTIVE' }
  >;

  createTicket(
    params: CreateTicketParams
  ): Promise<{ status: 'created' | 'idempotent' | 'conflict'; data?: TicketWithSignature }>;
  searchTickets(
    q: string,
    page: number,
    limit: number
  ): Promise<{ items: TicketWithSignature[]; total: number }>;
  getTicketById(ticketId: string): Promise<TicketWithSignature | null>;
  lookupTicketsByVerificationCode(code: string): Promise<TicketWithSignature[]>;
  cancelTicket(
    ticketId: string,
    reason: string,
    actorId: string
  ): Promise<
    { ok: true; ticket: TicketRecord } | { ok: false; code: 'NOT_FOUND' | 'ALREADY_CANCELLED' }
  >;

  registerDevice(input: {
    deviceId: string;
    userId: string;
    label: string;
    appVersion?: string;
  }): Promise<RegisteredDeviceRecord>;
  getDevice(deviceId: string): Promise<RegisteredDeviceRecord | null>;
  listDevices(): Promise<RegisteredDeviceRecord[]>;
  updateDeviceStatus(
    deviceId: string,
    status: 'APPROVED' | 'BLOCKED',
    actorId: string
  ): Promise<RegisteredDeviceRecord | null>;

  getVerificationLogByEventId(eventId: string): Promise<VerificationLogRecord | null>;
  listVerificationHistory(
    ticketId: string,
    page: number,
    limit: number
  ): Promise<{ items: VerificationLogRecord[]; total: number }>;

  withTicketLock<T>(ticketId: string | null, fn: () => Promise<T>): Promise<T>;
  getTicketUsage(ticketId: string): Promise<TicketUsageRecord | null>;
  getTicketLogs(ticketId: string): Promise<VerificationLogRecord[]>;
  countRecentInvalidScansForDevice(deviceId: string, sinceIso: string): Promise<number>;
  commitScanOutcome(params: {
    log: VerificationLogRecord;
    updateUsage: boolean;
    alert?: { type: string; severity: AlertSeverity; ticketId: string | null };
    suspiciousDeviceAlert?: boolean;
  }): Promise<void>;

  recordSyncBatch(batch: SyncEventRecord): Promise<void>;
  getSyncBatch(batchId: string): Promise<SyncEventRecord | null>;

  getUnexpiredCancelledTicketIds(nowIso: string): Promise<string[]>;
  getRevokedKids(): Promise<string[]>;

  listAlerts(
    page: number,
    limit: number,
    status?: AlertStatus
  ): Promise<{ items: FraudAlertRecord[]; total: number }>;
  updateAlertStatus(
    id: string,
    status: 'ACKNOWLEDGED' | 'RESOLVED',
    actorId: string
  ): Promise<FraudAlertRecord | null>;

  getDashboardStats(): Promise<DashboardStats>;
  appendAuditLog(
    actorId: string | null,
    action: string,
    target: string | null,
    metadata?: Record<string, unknown>
  ): Promise<void>;

  cleanupExpiredRecords(
    scanCutoffIso: string,
    auditCutoffIso: string
  ): Promise<{
    skipped: boolean;
    detachedFraudAlerts: number;
    deletedVerificationLogs: number;
    deletedAuditLogs: number;
  }>;
}

const INVALID_RESULTS_FOR_DEVICE_ALERT = new Set<ScanResult>([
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

export const DEFAULT_CHECKPOINTS: CheckpointRecord[] = [
  { code: 'NDLS-G1', name: 'New Delhi Gate 1', type: 'ENTRY', stationCode: 'NDLS' },
  { code: 'NDLS-G2', name: 'New Delhi Gate 2', type: 'ENTRY', stationCode: 'NDLS' },
  { code: 'DDN-G1', name: 'Dehradun Gate 1', type: 'ENTRY', stationCode: 'DDN' },
  { code: 'ONBOARD-1', name: 'Onboard Coach Inspection', type: 'ONBOARD', stationCode: null },
];

export const DEV_USERS_SEED: Array<{
  id: string;
  email: string;
  name: string;
  role: Role;
  password: string;
}> = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'admin@railguard.dev',
    name: 'Super Admin',
    role: 'SUPER_ADMIN',
    password: 'AdminPassword123!',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'operator@railguard.dev',
    name: 'Counter Operator',
    role: 'OPERATOR',
    password: 'OperatorPassword123!',
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    email: 'tte@railguard.dev',
    name: 'Onboard TTE',
    role: 'TTE',
    password: 'TtePassword123!',
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    email: 'security@railguard.dev',
    name: 'Security Admin',
    role: 'SECURITY_ADMIN',
    password: 'SecurityPassword123!',
  },
];

export class InMemoryRepository implements Repository {
  private users = new Map<string, UserRecord>();
  private keys = new Map<string, CryptographicKeyRecord>();
  private tickets = new Map<string, TicketRecord>();
  private ticketSignatures = new Map<string, TicketSignatureRecord>();
  private checkpoints = new Map<string, CheckpointRecord>();
  private devices = new Map<string, RegisteredDeviceRecord>();
  private verificationLogs = new Map<string, VerificationLogRecord>();
  private ticketUsage = new Map<string, TicketUsageRecord>();
  private fraudAlerts = new Map<string, FraudAlertRecord>();
  private syncEvents = new Map<string, SyncEventRecord>();
  private auditLogs: AuditLogRecord[] = [];
  private serialCounter = 1;
  private auditSeq = 1;
  private ticketLocks = new Map<string, Promise<void>>();
  private simulateDbError = false;

  constructor(private readonly keyEncryptionKey: Buffer) {}

  setSimulateDbError(flag: boolean): void {
    this.simulateDbError = flag;
  }

  private assertHealthy(): void {
    if (this.simulateDbError) {
      throw new Error('Simulated database outage');
    }
  }

  async init(): Promise<void> {
    for (const cp of DEFAULT_CHECKPOINTS) {
      if (!this.checkpoints.has(cp.code)) {
        this.checkpoints.set(cp.code, { ...cp });
      }
    }

    for (const u of DEV_USERS_SEED) {
      if (!this.users.has(u.id)) {
        const passwordHash = bcrypt.hashSync(u.password, 8);
        this.users.set(u.id, {
          id: u.id,
          email: u.email,
          name: u.name,
          role: u.role,
          passwordHash,
          active: true,
          createdAt: new Date().toISOString(),
        });
      }
    }

    if (this.keys.size === 0) {
      const { seed, publicKeyHex } = generateEd25519KeyPair();
      const kid = 'rg-2026-01';
      const encrypted = encryptPrivateKey(seed, kid, this.keyEncryptionKey);
      this.keys.set(kid, {
        kid,
        algorithm: 'Ed25519',
        publicKey: publicKeyHex,
        encryptedPrivateKey: encrypted.encryptedPrivateKey,
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
        retiredAt: null,
        revokedAt: null,
      });
    }
  }

  async close(): Promise<void> {
    // no-op for in-memory
  }

  async healthCheck(): Promise<void> {
    this.assertHealthy();
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    this.assertHealthy();
    const norm = email.toLowerCase();
    for (const u of this.users.values()) {
      if (u.email.toLowerCase() === norm) return { ...u };
    }
    return null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    this.assertHealthy();
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async listUsers(): Promise<Omit<UserRecord, 'passwordHash'>[]> {
    this.assertHealthy();
    return Array.from(this.users.values()).map(({ passwordHash: _, mfaSecret: _s, ...rest }) => ({
      ...rest,
      mfaEnabled: Boolean(rest.mfaEnabled),
      mustChangePassword: Boolean(rest.mustChangePassword),
    }));
  }

  async createUser(input: {
    email: string;
    name: string;
    role: Role;
    passwordHash: string;
    active?: boolean;
  }): Promise<Omit<UserRecord, 'passwordHash'>> {
    this.assertHealthy();
    const existing = await this.findUserByEmail(input.email);
    if (existing) {
      throw new Error('EMAIL_EXISTS');
    }
    const user: UserRecord = {
      id: uuidv4(),
      email: input.email.toLowerCase(),
      name: input.name,
      role: input.role,
      passwordHash: input.passwordHash,
      active: input.active ?? true,
      createdAt: new Date().toISOString(),
      mfaEnabled: false,
      mfaSecret: null,
      mustChangePassword: false,
    };
    this.users.set(user.id, user);
    const { passwordHash: _, mfaSecret: _s, ...rest } = user;
    return rest;
  }

  async updateUser(
    id: string,
    patch: { role?: Role; active?: boolean }
  ): Promise<Omit<UserRecord, 'passwordHash'> | null> {
    this.assertHealthy();
    const user = this.users.get(id);
    if (!user) return null;
    const updated: UserRecord = {
      ...user,
      role: patch.role ?? user.role,
      active: patch.active ?? user.active,
    };
    this.users.set(id, updated);
    const { passwordHash: _, mfaSecret: _s, ...rest } = updated;
    return rest;
  }

  async updateUserMfa(
    id: string,
    patch: { mfaSecret?: string | null; mfaEnabled?: boolean }
  ): Promise<boolean> {
    this.assertHealthy();
    const user = this.users.get(id);
    if (!user) return false;
    this.users.set(id, {
      ...user,
      mfaSecret: patch.mfaSecret !== undefined ? patch.mfaSecret : user.mfaSecret,
      mfaEnabled: patch.mfaEnabled !== undefined ? patch.mfaEnabled : user.mfaEnabled,
    });
    return true;
  }

  async updateUserPassword(
    id: string,
    passwordHash: string,
    mustChangePassword = false
  ): Promise<boolean> {
    this.assertHealthy();
    const user = this.users.get(id);
    if (!user) return false;
    this.users.set(id, {
      ...user,
      passwordHash,
      mustChangePassword,
    });
    return true;
  }

  async listCheckpoints(): Promise<CheckpointRecord[]> {
    this.assertHealthy();
    return Array.from(this.checkpoints.values()).map((c) => ({ ...c }));
  }

  async getCheckpoint(code: string): Promise<CheckpointRecord | null> {
    this.assertHealthy();
    const cp = this.checkpoints.get(code);
    return cp ? { ...cp } : null;
  }

  async getActiveKey(): Promise<CryptographicKeyRecord | null> {
    this.assertHealthy();
    for (const k of this.keys.values()) {
      if (k.status === 'ACTIVE') return { ...k };
    }
    return null;
  }

  async getKeyByKid(kid: string): Promise<CryptographicKeyRecord | null> {
    this.assertHealthy();
    const k = this.keys.get(kid);
    return k ? { ...k } : null;
  }

  async listKeys(): Promise<CryptographicKeyRecord[]> {
    this.assertHealthy();
    return Array.from(this.keys.values()).map((k) => ({ ...k }));
  }

  async rotateKey(actorId: string): Promise<CryptographicKeyRecord> {
    this.assertHealthy();
    const now = new Date().toISOString();
    for (const [kid, k] of this.keys.entries()) {
      if (k.status === 'ACTIVE') {
        this.keys.set(kid, { ...k, status: 'RETIRED', retiredAt: now });
      }
    }
    const { seed, publicKeyHex } = generateEd25519KeyPair();
    const newKid = `rg-${new Date().getUTCFullYear()}-${String(this.keys.size + 1).padStart(2, '0')}-${crypto.randomBytes(2).toString('hex')}`;
    const encrypted = encryptPrivateKey(seed, newKid, this.keyEncryptionKey);
    const newKey: CryptographicKeyRecord = {
      kid: newKid,
      algorithm: 'Ed25519',
      publicKey: publicKeyHex,
      encryptedPrivateKey: encrypted.encryptedPrivateKey,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      status: 'ACTIVE',
      createdAt: now,
      retiredAt: null,
      revokedAt: null,
    };
    this.keys.set(newKid, newKey);
    await this.appendAuditLog(actorId, 'KEY_ROTATED', newKid, {});
    return { ...newKey };
  }

  async revokeKey(
    kid: string,
    actorId: string
  ): Promise<
    { ok: true; key: CryptographicKeyRecord } | { ok: false; code: 'NOT_FOUND' | 'IS_ACTIVE' }
  > {
    this.assertHealthy();
    const existing = this.keys.get(kid);
    if (!existing) return { ok: false, code: 'NOT_FOUND' };
    if (existing.status === 'ACTIVE') return { ok: false, code: 'IS_ACTIVE' };
    const updated: CryptographicKeyRecord = {
      ...existing,
      status: 'REVOKED',
      revokedAt: new Date().toISOString(),
    };
    this.keys.set(kid, updated);
    await this.appendAuditLog(actorId, 'KEY_REVOKED', kid, {});
    return { ok: true, key: { ...updated } };
  }

  async createTicket(
    params: CreateTicketParams
  ): Promise<{ status: 'created' | 'idempotent' | 'conflict'; data?: TicketWithSignature }> {
    this.assertHealthy();

    for (const t of this.tickets.values()) {
      if (t.createdBy === params.createdBy && t.idempotencyKey === params.idempotencyKey) {
        if (t.requestHash === params.requestHash) {
          const sig = this.ticketSignatures.get(t.id)!;
          return { status: 'idempotent', data: { ticket: { ...t }, sig: { ...sig } } };
        }
        return { status: 'conflict' };
      }
    }

    const activeKey = await this.getActiveKey();
    if (!activeKey || !activeKey.encryptedPrivateKey || !activeKey.iv || !activeKey.authTag) {
      throw new Error('No active signing key available');
    }

    const seed = decryptPrivateKey(
      {
        encryptedPrivateKey: activeKey.encryptedPrivateKey,
        iv: activeKey.iv,
        authTag: activeKey.authTag,
      },
      activeKey.kid,
      this.keyEncryptionKey
    );

    const ticketId = uuidv4();
    const serialNo = `RG27${String(this.serialCounter++).padStart(6, '0')}`;
    const issuedAtDate = new Date();
    const issuedAt = issuedAtDate.toISOString();
    const iat = Math.floor(issuedAtDate.getTime() / 1000);
    const nbf = Math.floor(new Date(params.validFrom).getTime() / 1000);
    const exp = Math.floor(new Date(params.validUntil).getTime() / 1000);

    const payload: TicketPayload = {
      v: 1,
      kid: activeKey.kid,
      tid: ticketId,
      sn: serialNo,
      pr: params.passengerRef,
      tr: params.trainNo,
      src: params.sourceCode,
      dst: params.destinationCode,
      jd: params.journeyDate,
      cls: params.travelClass,
      ch: params.coach,
      st: params.seat,
      fare: params.farePaise,
      iat,
      nbf,
      exp,
    };

    const signed = signTicketPayload(payload, seed);

    const ticket: TicketRecord = {
      id: ticketId,
      serialNo,
      bookingRef: params.bookingRef,
      passengerRef: params.passengerRef,
      trainNo: params.trainNo,
      trainName: params.trainName,
      sourceCode: params.sourceCode,
      destinationCode: params.destinationCode,
      journeyDate: params.journeyDate,
      travelClass: params.travelClass,
      coach: params.coach,
      seat: params.seat,
      farePaise: params.farePaise,
      status: 'ACTIVE',
      validFrom: params.validFrom,
      validUntil: params.validUntil,
      issuedAt,
      cancelledAt: null,
      cancelReason: null,
      createdBy: params.createdBy,
      idempotencyKey: params.idempotencyKey,
      requestHash: params.requestHash,
    };

    const sig: TicketSignatureRecord = {
      ticketId,
      kid: activeKey.kid,
      payload: signed.payloadJson,
      payloadHash: signed.payloadHash,
      signature: signed.signatureB64,
      verificationCode: signed.verificationCode,
      createdAt: issuedAt,
    };

    this.tickets.set(ticketId, ticket);
    this.ticketSignatures.set(ticketId, sig);
    await this.appendAuditLog(params.createdBy, 'TICKET_CREATED', ticketId, { serialNo });

    return { status: 'created', data: { ticket: { ...ticket }, sig: { ...sig } } };
  }

  async searchTickets(
    q: string,
    page: number,
    limit: number
  ): Promise<{ items: TicketWithSignature[]; total: number }> {
    this.assertHealthy();
    const query = q.trim().toLowerCase();
    const all = Array.from(this.tickets.values())
      .filter((t) => {
        if (!query) return true;
        const sig = this.ticketSignatures.get(t.id);
        return (
          t.serialNo.toLowerCase().includes(query) ||
          t.bookingRef.toLowerCase().includes(query) ||
          t.trainNo.toLowerCase().includes(query) ||
          t.passengerRef.toLowerCase().includes(query) ||
          (sig?.verificationCode.toLowerCase().includes(query) ?? false)
        );
      })
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

    const total = all.length;
    const start = (page - 1) * limit;
    const slice = all.slice(start, start + limit);
    return {
      items: slice.map((t) => ({
        ticket: { ...t },
        sig: { ...this.ticketSignatures.get(t.id)! },
      })),
      total,
    };
  }

  async getTicketById(ticketId: string): Promise<TicketWithSignature | null> {
    this.assertHealthy();
    const ticket = this.tickets.get(ticketId);
    const sig = this.ticketSignatures.get(ticketId);
    if (!ticket || !sig) return null;
    return { ticket: { ...ticket }, sig: { ...sig } };
  }

  async lookupTicketsByVerificationCode(code: string): Promise<TicketWithSignature[]> {
    this.assertHealthy();
    const norm = code.toUpperCase();
    const matches: TicketWithSignature[] = [];
    for (const sig of this.ticketSignatures.values()) {
      if (sig.verificationCode === norm) {
        const ticket = this.tickets.get(sig.ticketId);
        if (ticket) {
          matches.push({ ticket: { ...ticket }, sig: { ...sig } });
        }
      }
    }
    return matches;
  }

  async cancelTicket(
    ticketId: string,
    reason: string,
    actorId: string
  ): Promise<
    { ok: true; ticket: TicketRecord } | { ok: false; code: 'NOT_FOUND' | 'ALREADY_CANCELLED' }
  > {
    this.assertHealthy();
    const ticket = this.tickets.get(ticketId);
    if (!ticket) return { ok: false, code: 'NOT_FOUND' };
    if (ticket.status === 'CANCELLED') return { ok: false, code: 'ALREADY_CANCELLED' };

    const updated: TicketRecord = {
      ...ticket,
      status: 'CANCELLED',
      cancelledAt: new Date().toISOString(),
      cancelReason: reason,
    };
    this.tickets.set(ticketId, updated);
    await this.appendAuditLog(actorId, 'TICKET_CANCELLED', ticketId, { reason });
    return { ok: true, ticket: { ...updated } };
  }

  async registerDevice(input: {
    deviceId: string;
    userId: string;
    label: string;
    appVersion?: string;
  }): Promise<RegisteredDeviceRecord> {
    this.assertHealthy();
    const existing = this.devices.get(input.deviceId);
    if (existing) {
      return { ...existing };
    }
    const dev: RegisteredDeviceRecord = {
      id: input.deviceId,
      userId: input.userId,
      label: input.label,
      appVersion: input.appVersion ?? null,
      status: 'PENDING',
      pendingCount: 0,
      lastSyncAt: null,
      createdAt: new Date().toISOString(),
    };
    this.devices.set(dev.id, dev);
    return { ...dev };
  }

  async getDevice(deviceId: string): Promise<RegisteredDeviceRecord | null> {
    this.assertHealthy();
    const d = this.devices.get(deviceId);
    return d ? { ...d } : null;
  }

  async listDevices(): Promise<RegisteredDeviceRecord[]> {
    this.assertHealthy();
    return Array.from(this.devices.values()).map((d) => ({ ...d }));
  }

  async updateDeviceStatus(
    deviceId: string,
    status: 'APPROVED' | 'BLOCKED',
    actorId: string
  ): Promise<RegisteredDeviceRecord | null> {
    this.assertHealthy();
    const d = this.devices.get(deviceId);
    if (!d) return null;
    const updated: RegisteredDeviceRecord = { ...d, status };
    this.devices.set(deviceId, updated);
    await this.appendAuditLog(actorId, `DEVICE_${status}`, deviceId, {});
    return { ...updated };
  }

  async getVerificationLogByEventId(eventId: string): Promise<VerificationLogRecord | null> {
    this.assertHealthy();
    const l = this.verificationLogs.get(eventId);
    return l ? { ...l } : null;
  }

  async listVerificationHistory(
    ticketId: string,
    page: number,
    limit: number
  ): Promise<{ items: VerificationLogRecord[]; total: number }> {
    this.assertHealthy();
    const matching = Array.from(this.verificationLogs.values())
      .filter((l) => l.ticketId === ticketId || l.claimedTicketId === ticketId)
      .sort((a, b) => b.serverTime.localeCompare(a.serverTime));
    const start = (page - 1) * limit;
    return {
      items: matching.slice(start, start + limit).map((l) => ({ ...l })),
      total: matching.length,
    };
  }

  async withTicketLock<T>(ticketId: string | null, fn: () => Promise<T>): Promise<T> {
    this.assertHealthy();
    if (!ticketId) return fn();

    const prev = this.ticketLocks.get(ticketId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.ticketLocks.set(ticketId, chained);

    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.ticketLocks.get(ticketId) === chained) {
        this.ticketLocks.delete(ticketId);
      }
    }
  }

  async getTicketUsage(ticketId: string): Promise<TicketUsageRecord | null> {
    this.assertHealthy();
    const u = this.ticketUsage.get(ticketId);
    return u ? { ...u } : null;
  }

  async getTicketLogs(ticketId: string): Promise<VerificationLogRecord[]> {
    this.assertHealthy();
    return Array.from(this.verificationLogs.values())
      .filter((l) => l.ticketId === ticketId)
      .sort((a, b) => a.deviceTime.localeCompare(b.deviceTime))
      .map((l) => ({ ...l }));
  }

  async countRecentInvalidScansForDevice(deviceId: string, sinceIso: string): Promise<number> {
    this.assertHealthy();
    let count = 0;
    for (const l of this.verificationLogs.values()) {
      if (
        l.deviceId === deviceId &&
        l.serverTime >= sinceIso &&
        INVALID_RESULTS_FOR_DEVICE_ALERT.has(l.result)
      ) {
        count++;
      }
    }
    return count;
  }

  async commitScanOutcome(params: {
    log: VerificationLogRecord;
    updateUsage: boolean;
    alert?: { type: string; severity: AlertSeverity; ticketId: string | null };
    suspiciousDeviceAlert?: boolean;
  }): Promise<void> {
    this.assertHealthy();
    const { log, updateUsage, alert, suspiciousDeviceAlert } = params;

    this.verificationLogs.set(log.eventId, { ...log });

    if (updateUsage && log.ticketId) {
      const existing = this.ticketUsage.get(log.ticketId);
      if (!existing) {
        this.ticketUsage.set(log.ticketId, {
          ticketId: log.ticketId,
          firstUsedAt: log.deviceTime,
          lastUsedAt: log.deviceTime,
          useCount: 1,
          lastDeviceId: log.deviceId,
          lastCheckpointCode: log.checkpointCode,
        });
      } else {
        this.ticketUsage.set(log.ticketId, {
          ...existing,
          lastUsedAt: log.deviceTime,
          useCount: existing.useCount + 1,
          lastDeviceId: log.deviceId,
          lastCheckpointCode: log.checkpointCode,
        });
      }
    }

    if (alert) {
      const id = uuidv4();
      this.fraudAlerts.set(id, {
        id,
        type: alert.type,
        severity: alert.severity,
        ticketId: alert.ticketId,
        deviceId: log.deviceId,
        eventId: log.eventId,
        status: 'OPEN',
        createdAt: log.serverTime,
        resolvedBy: null,
        resolvedAt: null,
      });
    }

    if (suspiciousDeviceAlert && log.deviceId) {
      const id = uuidv4();
      this.fraudAlerts.set(id, {
        id,
        type: 'SUSPICIOUS_DEVICE',
        severity: 'HIGH',
        ticketId: null,
        deviceId: log.deviceId,
        eventId: log.eventId,
        status: 'OPEN',
        createdAt: log.serverTime,
        resolvedBy: null,
        resolvedAt: null,
      });
    }
  }

  async recordSyncBatch(batch: SyncEventRecord): Promise<void> {
    this.assertHealthy();
    this.syncEvents.set(batch.batchId, { ...batch });
    if (batch.deviceId) {
      const dev = this.devices.get(batch.deviceId);
      if (dev) {
        this.devices.set(batch.deviceId, { ...dev, lastSyncAt: batch.createdAt });
      }
    }
  }

  async getSyncBatch(batchId: string): Promise<SyncEventRecord | null> {
    this.assertHealthy();
    const b = this.syncEvents.get(batchId);
    return b ? { ...b } : null;
  }

  async getUnexpiredCancelledTicketIds(nowIso: string): Promise<string[]> {
    this.assertHealthy();
    return Array.from(this.tickets.values())
      .filter((t) => t.status === 'CANCELLED' && t.validUntil > nowIso)
      .map((t) => t.id);
  }

  async getRevokedKids(): Promise<string[]> {
    this.assertHealthy();
    return Array.from(this.keys.values())
      .filter((k) => k.status === 'REVOKED')
      .map((k) => k.kid);
  }

  async listAlerts(
    page: number,
    limit: number,
    status?: AlertStatus
  ): Promise<{ items: FraudAlertRecord[]; total: number }> {
    this.assertHealthy();
    const all = Array.from(this.fraudAlerts.values())
      .filter((a) => !status || a.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const start = (page - 1) * limit;
    return {
      items: all.slice(start, start + limit).map((a) => ({ ...a })),
      total: all.length,
    };
  }

  async updateAlertStatus(
    id: string,
    status: 'ACKNOWLEDGED' | 'RESOLVED',
    actorId: string
  ): Promise<FraudAlertRecord | null> {
    this.assertHealthy();
    const a = this.fraudAlerts.get(id);
    if (!a) return null;
    const updated: FraudAlertRecord = {
      ...a,
      status,
      resolvedBy: status === 'RESOLVED' ? actorId : a.resolvedBy,
      resolvedAt: status === 'RESOLVED' ? new Date().toISOString() : a.resolvedAt,
    };
    this.fraudAlerts.set(id, updated);
    await this.appendAuditLog(actorId, `ALERT_${status}`, id, {});
    return { ...updated };
  }

  async getDashboardStats(): Promise<DashboardStats> {
    this.assertHealthy();
    const tickets = Array.from(this.tickets.values());
    const logs = Array.from(this.verificationLogs.values());
    const alerts = Array.from(this.fraudAlerts.values());
    const devices = Array.from(this.devices.values());

    const validSet = new Set<ScanResult>(['VALID', 'RECHECK', 'OFFLINE_VERIFIED']);
    const byDate = new Map<string, { date: string; total: number; valid: number; invalid: number }>();

    for (const l of logs) {
      const date = l.serverTime.slice(0, 10);
      const entry = byDate.get(date) ?? { date, total: 0, valid: 0, invalid: 0 };
      entry.total += 1;
      if (validSet.has(l.result)) {
        entry.valid += 1;
      } else {
        entry.invalid += 1;
      }
      byDate.set(date, entry);
    }

    return {
      totalTickets: tickets.length,
      activeTickets: tickets.filter((t) => t.status === 'ACTIVE').length,
      cancelledTickets: tickets.filter((t) => t.status === 'CANCELLED').length,
      totalScans: logs.length,
      validScans: logs.filter((l) => validSet.has(l.result)).length,
      invalidScans: logs.filter((l) => !validSet.has(l.result)).length,
      openAlerts: alerts.filter((a) => a.status === 'OPEN').length,
      devicesTotal: devices.length,
      devicesApproved: devices.filter((d) => d.status === 'APPROVED').length,
      dailyScans: Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  async appendAuditLog(
    actorId: string | null,
    action: string,
    target: string | null,
    metadata: Record<string, unknown> = {}
  ): Promise<void> {
    this.auditLogs.push({
      id: this.auditSeq++,
      actorId,
      action,
      target,
      metadata,
      createdAt: new Date().toISOString(),
    });
  }

  async cleanupExpiredRecords(
    scanCutoffIso: string,
    auditCutoffIso: string
  ): Promise<{
    skipped: boolean;
    detachedFraudAlerts: number;
    deletedVerificationLogs: number;
    deletedAuditLogs: number;
  }> {
    this.assertHealthy();
    const expiredEventIds = new Set<string>();
    for (const [eventId, log] of this.verificationLogs.entries()) {
      if (log.serverTime < scanCutoffIso) {
        expiredEventIds.add(eventId);
      }
    }

    let detachedFraudAlerts = 0;
    if (expiredEventIds.size > 0) {
      for (const [id, alert] of this.fraudAlerts.entries()) {
        if (alert.eventId && expiredEventIds.has(alert.eventId)) {
          this.fraudAlerts.set(id, { ...alert, eventId: null });
          detachedFraudAlerts += 1;
        }
      }
      for (const eventId of expiredEventIds) {
        this.verificationLogs.delete(eventId);
      }
    }

    const beforeAuditCount = this.auditLogs.length;
    this.auditLogs = this.auditLogs.filter((entry) => entry.createdAt >= auditCutoffIso);
    const deletedAuditLogs = beforeAuditCount - this.auditLogs.length;

    return {
      skipped: false,
      detachedFraudAlerts,
      deletedVerificationLogs: expiredEventIds.size,
      deletedAuditLogs,
    };
  }
}

export class PostgresRepository implements Repository {
  private pool: Pool;
  private txStorage = new AsyncLocalStorage<PoolClient>();

  private get db(): Pool | PoolClient {
    return this.txStorage.getStore() ?? this.pool;
  }

  constructor(
    databaseUrl: string,
    private readonly keyEncryptionKey: Buffer
  ) {
    const useSsl = process.env.DB_SSL === 'true' || databaseUrl.includes('sslmode=require');
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
      ...(useSsl
        ? { ssl: { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } }
        : {}),
    });
  }

  private async withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const active = this.txStorage.getStore();
    if (active) {
      return fn(active);
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await this.txStorage.run(client, () => fn(client));
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async init(): Promise<void> {
    await this.pool.query(
      `alter table users
       add column if not exists mfa_enabled boolean not null default false,
       add column if not exists mfa_secret text,
       add column if not exists must_change_password boolean not null default false`
    );

    for (const cp of DEFAULT_CHECKPOINTS) {
      await this.pool.query(
        `insert into checkpoints (code, name, type, station_code)
         values ($1, $2, $3, $4)
         on conflict (code) do nothing`,
        [cp.code, cp.name, cp.type, cp.stationCode]
      );
    }

    const activeRes = await this.pool.query(
      `select kid from cryptographic_keys where status = 'ACTIVE' limit 1`
    );
    if (activeRes.rowCount === 0) {
      const { seed, publicKeyHex } = generateEd25519KeyPair();
      const kid = `rg-2026-01-${crypto.randomBytes(2).toString('hex')}`;
      const encrypted = encryptPrivateKey(seed, kid, this.keyEncryptionKey);
      await this.pool.query(
        `insert into cryptographic_keys (kid, algorithm, public_key, encrypted_private_key, iv, auth_tag, status)
         values ($1, 'Ed25519', $2, $3, $4, $5, 'ACTIVE')`,
        [kid, publicKeyHex, encrypted.encryptedPrivateKey, encrypted.iv, encrypted.authTag]
      );
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async healthCheck(): Promise<void> {
    await this.pool.query('select 1');
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const res = await this.pool.query(
      `select u.id, u.email, u.name, r.name as role, u.password_hash, u.active, u.created_at,
              u.mfa_enabled, u.mfa_secret, u.must_change_password
       from users u join roles r on u.role_id = r.id
       where lower(u.email) = lower($1) limit 1`,
      [email]
    );
    if (res.rowCount === 0) return null;
    const row = res.rows[0];
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      passwordHash: row.password_hash,
      active: row.active,
      createdAt: new Date(row.created_at).toISOString(),
      mfaEnabled: Boolean(row.mfa_enabled),
      mfaSecret: row.mfa_secret ?? null,
      mustChangePassword: Boolean(row.must_change_password),
    };
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const res = await this.pool.query(
      `select u.id, u.email, u.name, r.name as role, u.password_hash, u.active, u.created_at,
              u.mfa_enabled, u.mfa_secret, u.must_change_password
       from users u join roles r on u.role_id = r.id
       where u.id = $1 limit 1`,
      [id]
    );
    if (res.rowCount === 0) return null;
    const row = res.rows[0];
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      passwordHash: row.password_hash,
      active: row.active,
      createdAt: new Date(row.created_at).toISOString(),
      mfaEnabled: Boolean(row.mfa_enabled),
      mfaSecret: row.mfa_secret ?? null,
      mustChangePassword: Boolean(row.must_change_password),
    };
  }

  async listUsers(): Promise<Omit<UserRecord, 'passwordHash'>[]> {
    const res = await this.pool.query(
      `select u.id, u.email, u.name, r.name as role, u.active, u.created_at,
              u.mfa_enabled, u.must_change_password
       from users u join roles r on u.role_id = r.id
       order by u.created_at desc`
    );
    return res.rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      role: r.role,
      active: r.active,
      createdAt: new Date(r.created_at).toISOString(),
      mfaEnabled: Boolean(r.mfa_enabled),
      mustChangePassword: Boolean(r.must_change_password),
    }));
  }

  async createUser(input: {
    email: string;
    name: string;
    role: Role;
    passwordHash: string;
    active?: boolean;
  }): Promise<Omit<UserRecord, 'passwordHash'>> {
    const roleRes = await this.pool.query(`select id from roles where name = $1`, [input.role]);
    const roleId = roleRes.rows[0].id;
    const id = uuidv4();
    const res = await this.pool.query(
      `insert into users (id, role_id, name, email, password_hash, active)
       values ($1, $2, $3, lower($4), $5, $6)
       returning id, email, name, active, created_at, mfa_enabled, must_change_password`,
      [id, roleId, input.name, input.email, input.passwordHash, input.active ?? true]
    );
    const row = res.rows[0];
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: input.role,
      active: row.active,
      createdAt: new Date(row.created_at).toISOString(),
      mfaEnabled: Boolean(row.mfa_enabled),
      mustChangePassword: Boolean(row.must_change_password),
    };
  }

  async updateUser(
    id: string,
    patch: { role?: Role; active?: boolean }
  ): Promise<Omit<UserRecord, 'passwordHash'> | null> {
    if (patch.role) {
      await this.pool.query(
        `update users set role_id = (select id from roles where name = $1) where id = $2`,
        [patch.role, id]
      );
    }
    if (patch.active !== undefined) {
      await this.pool.query(`update users set active = $1 where id = $2`, [patch.active, id]);
    }
    const updated = await this.findUserById(id);
    if (!updated) return null;
    const { passwordHash: _, mfaSecret: _s, ...rest } = updated;
    return rest;
  }

  async updateUserMfa(
    id: string,
    patch: { mfaSecret?: string | null; mfaEnabled?: boolean }
  ): Promise<boolean> {
    const sets: string[] = [];
    const values: unknown[] = [];
    let idx = 1;
    if (patch.mfaSecret !== undefined) {
      sets.push(`mfa_secret = $${idx++}`);
      values.push(patch.mfaSecret);
    }
    if (patch.mfaEnabled !== undefined) {
      sets.push(`mfa_enabled = $${idx++}`);
      values.push(patch.mfaEnabled);
    }
    if (sets.length === 0) return true;
    values.push(id);
    const res = await this.pool.query(
      `update users set ${sets.join(', ')} where id = $${idx}`,
      values
    );
    return (res.rowCount ?? 0) > 0;
  }

  async updateUserPassword(
    id: string,
    passwordHash: string,
    mustChangePassword = false
  ): Promise<boolean> {
    const res = await this.pool.query(
      `update users set password_hash = $1, must_change_password = $2 where id = $3`,
      [passwordHash, mustChangePassword, id]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async listCheckpoints(): Promise<CheckpointRecord[]> {
    const res = await this.pool.query(
      `select code, name, type, station_code from checkpoints order by code`
    );
    return res.rows.map((r) => ({
      code: r.code,
      name: r.name,
      type: r.type,
      stationCode: r.station_code,
    }));
  }

  async getCheckpoint(code: string): Promise<CheckpointRecord | null> {
    const res = await this.pool.query(
      `select code, name, type, station_code from checkpoints where code = $1`,
      [code]
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return { code: r.code, name: r.name, type: r.type, stationCode: r.station_code };
  }

  private mapKeyRow(r: any): CryptographicKeyRecord {
    return {
      kid: r.kid,
      algorithm: 'Ed25519',
      publicKey: r.public_key,
      encryptedPrivateKey: r.encrypted_private_key,
      iv: r.iv,
      authTag: r.auth_tag,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
      retiredAt: r.retired_at ? new Date(r.retired_at).toISOString() : null,
      revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
    };
  }

  async getActiveKey(): Promise<CryptographicKeyRecord | null> {
    const res = await this.pool.query(
      `select * from cryptographic_keys where status = 'ACTIVE' limit 1`
    );
    return res.rowCount ? this.mapKeyRow(res.rows[0]) : null;
  }

  async getKeyByKid(kid: string): Promise<CryptographicKeyRecord | null> {
    const res = await this.pool.query(`select * from cryptographic_keys where kid = $1`, [kid]);
    return res.rowCount ? this.mapKeyRow(res.rows[0]) : null;
  }

  async listKeys(): Promise<CryptographicKeyRecord[]> {
    const res = await this.pool.query(
      `select * from cryptographic_keys order by created_at desc`
    );
    return res.rows.map((r) => this.mapKeyRow(r));
  }

  async rotateKey(actorId: string): Promise<CryptographicKeyRecord> {
    return this.withTx(async (client) => {
      await client.query(
        `update cryptographic_keys set status = 'RETIRED', retired_at = now() where status = 'ACTIVE'`
      );
      const { seed, publicKeyHex } = generateEd25519KeyPair();
      const newKid = `rg-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex')}`;
      const encrypted = encryptPrivateKey(seed, newKid, this.keyEncryptionKey);
      const res = await client.query(
        `insert into cryptographic_keys (kid, algorithm, public_key, encrypted_private_key, iv, auth_tag, status)
         values ($1, 'Ed25519', $2, $3, $4, $5, 'ACTIVE') returning *`,
        [newKid, publicKeyHex, encrypted.encryptedPrivateKey, encrypted.iv, encrypted.authTag]
      );
      await client.query(
        `insert into audit_logs (actor_id, action, target, metadata) values ($1, 'KEY_ROTATED', $2, '{}')`,
        [actorId, newKid]
      );
      return this.mapKeyRow(res.rows[0]);
    });
  }

  async revokeKey(
    kid: string,
    actorId: string
  ): Promise<
    { ok: true; key: CryptographicKeyRecord } | { ok: false; code: 'NOT_FOUND' | 'IS_ACTIVE' }
  > {
    return this.withTx(async (client) => {
      const res = await client.query(
        `select * from cryptographic_keys where kid = $1 for update`,
        [kid]
      );
      if (res.rowCount === 0) return { ok: false, code: 'NOT_FOUND' };
      if (res.rows[0].status === 'ACTIVE') return { ok: false, code: 'IS_ACTIVE' };
      const upd = await client.query(
        `update cryptographic_keys set status = 'REVOKED', revoked_at = now() where kid = $1 returning *`,
        [kid]
      );
      await client.query(
        `insert into audit_logs (actor_id, action, target, metadata) values ($1, 'KEY_REVOKED', $2, '{}')`,
        [actorId, kid]
      );
      return { ok: true, key: this.mapKeyRow(upd.rows[0]) };
    });
  }

  private mapTicketJoinRow(r: any): TicketWithSignature {
    return {
      ticket: {
        id: r.id,
        serialNo: r.serial_no,
        bookingRef: r.booking_ref,
        passengerRef: r.passenger_ref,
        trainNo: r.train_no,
        trainName: r.train_name,
        sourceCode: r.source_code,
        destinationCode: r.destination_code,
        journeyDate:
          r.journey_date instanceof Date
            ? `${r.journey_date.getFullYear()}-${String(r.journey_date.getMonth() + 1).padStart(2, '0')}-${String(r.journey_date.getDate()).padStart(2, '0')}`
            : String(r.journey_date).slice(0, 10),
        travelClass: r.travel_class,
        coach: r.coach,
        seat: r.seat ?? '',
        farePaise: Number(r.fare_paise),
        status: r.status,
        validFrom: new Date(r.valid_from).toISOString(),
        validUntil: new Date(r.valid_until).toISOString(),
        issuedAt: new Date(r.issued_at).toISOString(),
        cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : null,
        cancelReason: r.cancel_reason,
        createdBy: r.created_by,
        idempotencyKey: r.idempotency_key,
        requestHash: r.request_hash,
      },
      sig: {
        ticketId: r.id,
        kid: r.kid,
        payload: r.payload,
        payloadHash: r.payload_hash,
        signature: r.signature,
        verificationCode: r.verification_code,
        createdAt: new Date(r.sig_created_at).toISOString(),
      },
    };
  }

  async createTicket(
    params: CreateTicketParams
  ): Promise<{ status: 'created' | 'idempotent' | 'conflict'; data?: TicketWithSignature }> {
    return this.withTx(async (client) => {
      const existing = await client.query(
        `select t.*, s.kid, s.payload, s.payload_hash, s.signature, s.verification_code, s.created_at as sig_created_at
         from tickets t join ticket_signatures s on t.id = s.ticket_id
         where t.created_by = $1 and t.idempotency_key = $2`,
        [params.createdBy, params.idempotencyKey]
      );
      if (existing.rowCount && existing.rowCount > 0) {
        const row = existing.rows[0];
        if (row.request_hash === params.requestHash) {
          return { status: 'idempotent', data: this.mapTicketJoinRow(row) };
        }
        return { status: 'conflict' };
      }

      const keyRes = await client.query(
        `select * from cryptographic_keys where status = 'ACTIVE' limit 1`
      );
      if (keyRes.rowCount === 0) throw new Error('No active signing key available');
      const activeKey = this.mapKeyRow(keyRes.rows[0]);
      const seed = decryptPrivateKey(
        {
          encryptedPrivateKey: activeKey.encryptedPrivateKey!,
          iv: activeKey.iv!,
          authTag: activeKey.authTag!,
        },
        activeKey.kid,
        this.keyEncryptionKey
      );

      const ticketId = uuidv4();
      const serialNo = `RG27${crypto.randomInt(100000, 999999)}`;
      const issuedAtDate = new Date();
      const iat = Math.floor(issuedAtDate.getTime() / 1000);
      const nbf = Math.floor(new Date(params.validFrom).getTime() / 1000);
      const exp = Math.floor(new Date(params.validUntil).getTime() / 1000);

      const payload: TicketPayload = {
        v: 1,
        kid: activeKey.kid,
        tid: ticketId,
        sn: serialNo,
        pr: params.passengerRef,
        tr: params.trainNo,
        src: params.sourceCode,
        dst: params.destinationCode,
        jd: params.journeyDate,
        cls: params.travelClass,
        ch: params.coach,
        st: params.seat,
        fare: params.farePaise,
        iat,
        nbf,
        exp,
      };
      const signed = signTicketPayload(payload, seed);

      await client.query(
        `insert into tickets (id, serial_no, booking_ref, passenger_ref, train_no, train_name,
          source_code, destination_code, journey_date, travel_class, coach, seat, fare_paise,
          status, valid_from, valid_until, issued_at, created_by, idempotency_key, request_hash)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'ACTIVE',$14,$15,$16,$17,$18,$19)`,
        [
          ticketId,
          serialNo,
          params.bookingRef,
          params.passengerRef,
          params.trainNo,
          params.trainName,
          params.sourceCode,
          params.destinationCode,
          params.journeyDate,
          params.travelClass,
          params.coach,
          params.seat,
          params.farePaise,
          params.validFrom,
          params.validUntil,
          issuedAtDate.toISOString(),
          params.createdBy,
          params.idempotencyKey,
          params.requestHash,
        ]
      );

      await client.query(
        `insert into ticket_signatures (ticket_id, kid, payload, payload_hash, signature, verification_code, created_at)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [
          ticketId,
          activeKey.kid,
          signed.payloadJson,
          signed.payloadHash,
          signed.signatureB64,
          signed.verificationCode,
          issuedAtDate.toISOString(),
        ]
      );

      await client.query(
        `insert into audit_logs (actor_id, action, target, metadata) values ($1, 'TICKET_CREATED', $2, $3)`,
        [params.createdBy, ticketId, JSON.stringify({ serialNo })]
      );

      const joined = await client.query(
        `select t.*, s.kid, s.payload, s.payload_hash, s.signature, s.verification_code, s.created_at as sig_created_at
         from tickets t join ticket_signatures s on t.id = s.ticket_id where t.id = $1`,
        [ticketId]
      );

      return { status: 'created', data: this.mapTicketJoinRow(joined.rows[0]) };
    });
  }

  async searchTickets(
    q: string,
    page: number,
    limit: number
  ): Promise<{ items: TicketWithSignature[]; total: number }> {
    const pattern = `%${q.trim()}%`;
    const offset = (page - 1) * limit;
    const countRes = await this.pool.query(
      `select count(*)::int as cnt from tickets t join ticket_signatures s on t.id = s.ticket_id
       where ($1 = '%%' or t.serial_no ilike $1 or t.booking_ref ilike $1 or t.train_no ilike $1 or t.passenger_ref ilike $1 or s.verification_code ilike $1)`,
      [pattern]
    );
    const res = await this.pool.query(
      `select t.*, s.kid, s.payload, s.payload_hash, s.signature, s.verification_code, s.created_at as sig_created_at
       from tickets t join ticket_signatures s on t.id = s.ticket_id
       where ($1 = '%%' or t.serial_no ilike $1 or t.booking_ref ilike $1 or t.train_no ilike $1 or t.passenger_ref ilike $1 or s.verification_code ilike $1)
       order by t.issued_at desc limit $2 offset $3`,
      [pattern, limit, offset]
    );
    return {
      items: res.rows.map((r) => this.mapTicketJoinRow(r)),
      total: countRes.rows[0].cnt,
    };
  }

  async getTicketById(ticketId: string): Promise<TicketWithSignature | null> {
    const res = await this.pool.query(
      `select t.*, s.kid, s.payload, s.payload_hash, s.signature, s.verification_code, s.created_at as sig_created_at
       from tickets t join ticket_signatures s on t.id = s.ticket_id where t.id = $1`,
      [ticketId]
    );
    return res.rowCount ? this.mapTicketJoinRow(res.rows[0]) : null;
  }

  async lookupTicketsByVerificationCode(code: string): Promise<TicketWithSignature[]> {
    const res = await this.pool.query(
      `select t.*, s.kid, s.payload, s.payload_hash, s.signature, s.verification_code, s.created_at as sig_created_at
       from tickets t join ticket_signatures s on t.id = s.ticket_id where s.verification_code = $1`,
      [code.toUpperCase()]
    );
    return res.rows.map((r) => this.mapTicketJoinRow(r));
  }

  async cancelTicket(
    ticketId: string,
    reason: string,
    actorId: string
  ): Promise<
    { ok: true; ticket: TicketRecord } | { ok: false; code: 'NOT_FOUND' | 'ALREADY_CANCELLED' }
  > {
    return this.withTx(async (client) => {
      const res = await client.query(`select * from tickets where id = $1 for update`, [ticketId]);
      if (res.rowCount === 0) return { ok: false, code: 'NOT_FOUND' };
      if (res.rows[0].status === 'CANCELLED') return { ok: false, code: 'ALREADY_CANCELLED' };
      await client.query(
        `update tickets set status = 'CANCELLED', cancelled_at = now(), cancel_reason = $1 where id = $2`,
        [reason, ticketId]
      );
      await client.query(
        `insert into audit_logs (actor_id, action, target, metadata) values ($1, 'TICKET_CANCELLED', $2, $3)`,
        [actorId, ticketId, JSON.stringify({ reason })]
      );
      const joined = await this.getTicketById(ticketId);
      return { ok: true, ticket: joined!.ticket };
    });
  }

  async registerDevice(input: {
    deviceId: string;
    userId: string;
    label: string;
    appVersion?: string;
  }): Promise<RegisteredDeviceRecord> {
    const res = await this.pool.query(
      `insert into registered_devices (id, user_id, label, app_version, status)
       values ($1, $2, $3, $4, 'PENDING')
       on conflict (id) do update set label = registered_devices.label
       returning *`,
      [input.deviceId, input.userId, input.label, input.appVersion ?? null]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      label: r.label,
      appVersion: r.app_version,
      status: r.status,
      pendingCount: r.pending_count,
      lastSyncAt: r.last_sync_at ? new Date(r.last_sync_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async getDevice(deviceId: string): Promise<RegisteredDeviceRecord | null> {
    const res = await this.pool.query(`select * from registered_devices where id = $1`, [deviceId]);
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      label: r.label,
      appVersion: r.app_version,
      status: r.status,
      pendingCount: r.pending_count,
      lastSyncAt: r.last_sync_at ? new Date(r.last_sync_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async listDevices(): Promise<RegisteredDeviceRecord[]> {
    const res = await this.pool.query(`select * from registered_devices order by created_at desc`);
    return res.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      label: r.label,
      appVersion: r.app_version,
      status: r.status,
      pendingCount: r.pending_count,
      lastSyncAt: r.last_sync_at ? new Date(r.last_sync_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async updateDeviceStatus(
    deviceId: string,
    status: 'APPROVED' | 'BLOCKED',
    actorId: string
  ): Promise<RegisteredDeviceRecord | null> {
    const res = await this.pool.query(
      `update registered_devices set status = $1 where id = $2 returning *`,
      [status, deviceId]
    );
    if (res.rowCount === 0) return null;
    await this.appendAuditLog(actorId, `DEVICE_${status}`, deviceId, {});
    const r = res.rows[0];
    return {
      id: r.id,
      userId: r.user_id,
      label: r.label,
      appVersion: r.app_version,
      status: r.status,
      pendingCount: r.pending_count,
      lastSyncAt: r.last_sync_at ? new Date(r.last_sync_at).toISOString() : null,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  private mapLogRow(r: any): VerificationLogRecord {
    return {
      eventId: r.event_id,
      ticketId: r.ticket_id,
      claimedTicketId: r.claimed_ticket_id,
      deviceId: r.device_id,
      userId: r.user_id,
      checkpointCode: r.checkpoint_code,
      checkpointType: r.checkpoint_type,
      trainNo: r.train_no,
      mode: r.mode,
      result: r.result,
      deviceTime: new Date(r.device_time).toISOString(),
      serverTime: new Date(r.server_time).toISOString(),
    };
  }

  async getVerificationLogByEventId(eventId: string): Promise<VerificationLogRecord | null> {
    const res = await this.pool.query(`select * from verification_logs where event_id = $1`, [
      eventId,
    ]);
    return res.rowCount ? this.mapLogRow(res.rows[0]) : null;
  }

  async listVerificationHistory(
    ticketId: string,
    page: number,
    limit: number
  ): Promise<{ items: VerificationLogRecord[]; total: number }> {
    const offset = (page - 1) * limit;
    const countRes = await this.pool.query(
      `select count(*)::int as cnt from verification_logs where ticket_id = $1 or claimed_ticket_id = $1`,
      [ticketId]
    );
    const res = await this.pool.query(
      `select * from verification_logs where ticket_id = $1 or claimed_ticket_id = $1
       order by server_time desc limit $2 offset $3`,
      [ticketId, limit, offset]
    );
    return {
      items: res.rows.map((r) => this.mapLogRow(r)),
      total: countRes.rows[0].cnt,
    };
  }

  async withTicketLock<T>(ticketId: string | null, fn: () => Promise<T>): Promise<T> {
    if (!ticketId) return fn();
    return this.withTx(async (client) => {
      await client.query(`select id from tickets where id = $1 for update`, [ticketId]);
      return fn();
    });
  }

  async getTicketUsage(ticketId: string): Promise<TicketUsageRecord | null> {
    const res = await this.db.query(`select * from ticket_usage where ticket_id = $1`, [
      ticketId,
    ]);
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      ticketId: r.ticket_id,
      firstUsedAt: new Date(r.first_used_at).toISOString(),
      lastUsedAt: new Date(r.last_used_at).toISOString(),
      useCount: Number(r.use_count),
      lastDeviceId: r.last_device_id,
      lastCheckpointCode: r.last_checkpoint_code,
    };
  }

  async getTicketLogs(ticketId: string): Promise<VerificationLogRecord[]> {
    const res = await this.db.query(
      `select * from verification_logs where ticket_id = $1 order by device_time asc`,
      [ticketId]
    );
    return res.rows.map((r) => this.mapLogRow(r));
  }

  async countRecentInvalidScansForDevice(deviceId: string, sinceIso: string): Promise<number> {
    const res = await this.db.query(
      `select count(*)::int as cnt from verification_logs
       where device_id = $1 and server_time >= $2
       and result not in ('VALID', 'RECHECK', 'OFFLINE_VERIFIED')`,
      [deviceId, sinceIso]
    );
    return res.rows[0].cnt;
  }

  async commitScanOutcome(params: {
    log: VerificationLogRecord;
    updateUsage: boolean;
    alert?: { type: string; severity: AlertSeverity; ticketId: string | null };
    suspiciousDeviceAlert?: boolean;
  }): Promise<void> {
    const { log, updateUsage, alert, suspiciousDeviceAlert } = params;
    await this.withTx(async (client) => {
      await client.query(
        `insert into verification_logs (event_id, ticket_id, claimed_ticket_id, device_id, user_id, checkpoint_code, checkpoint_type, train_no, mode, result, device_time, server_time)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          log.eventId,
          log.ticketId,
          log.claimedTicketId,
          log.deviceId,
          log.userId,
          log.checkpointCode,
          log.checkpointType,
          log.trainNo,
          log.mode,
          log.result,
          log.deviceTime,
          log.serverTime,
        ]
      );

      if (updateUsage && log.ticketId) {
        await client.query(
          `insert into ticket_usage (ticket_id, first_used_at, last_used_at, use_count, last_device_id, last_checkpoint_code)
           values ($1, $2, $2, 1, $3, $4)
           on conflict (ticket_id) do update set
             last_used_at = excluded.last_used_at,
             use_count = ticket_usage.use_count + 1,
             last_device_id = excluded.last_device_id,
             last_checkpoint_code = excluded.last_checkpoint_code`,
          [log.ticketId, log.deviceTime, log.deviceId, log.checkpointCode]
        );
      }

      if (alert) {
        await client.query(
          `insert into fraud_alerts (type, severity, ticket_id, device_id, event_id, status, created_at)
           values ($1, $2, $3, $4, $5, 'OPEN', $6)`,
          [alert.type, alert.severity, alert.ticketId, log.deviceId, log.eventId, log.serverTime]
        );
      }

      if (suspiciousDeviceAlert && log.deviceId) {
        await client.query(
          `insert into fraud_alerts (type, severity, ticket_id, device_id, event_id, status, created_at)
           values ('SUSPICIOUS_DEVICE', 'HIGH', null, $1, $2, 'OPEN', $3)`,
          [log.deviceId, log.eventId, log.serverTime]
        );
      }
    });
  }

  async recordSyncBatch(batch: SyncEventRecord): Promise<void> {
    await this.pool.query(
      `insert into sync_events (batch_id, device_id, received, accepted, duplicates, rejected, created_at)
       values ($1,$2,$3,$4,$5,$6,$7) on conflict (batch_id) do nothing`,
      [
        batch.batchId,
        batch.deviceId,
        batch.received,
        batch.accepted,
        batch.duplicates,
        batch.rejected,
        batch.createdAt,
      ]
    );
    await this.pool.query(`update registered_devices set last_sync_at = $1 where id = $2`, [
      batch.createdAt,
      batch.deviceId,
    ]);
  }

  async getSyncBatch(batchId: string): Promise<SyncEventRecord | null> {
    const res = await this.pool.query(`select * from sync_events where batch_id = $1`, [batchId]);
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      batchId: r.batch_id,
      deviceId: r.device_id,
      received: r.received,
      accepted: r.accepted,
      duplicates: r.duplicates,
      rejected: r.rejected,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async getUnexpiredCancelledTicketIds(nowIso: string): Promise<string[]> {
    const res = await this.pool.query(
      `select id from tickets where status = 'CANCELLED' and valid_until > $1`,
      [nowIso]
    );
    return res.rows.map((r) => r.id);
  }

  async getRevokedKids(): Promise<string[]> {
    const res = await this.pool.query(
      `select kid from cryptographic_keys where status = 'REVOKED'`
    );
    return res.rows.map((r) => r.kid);
  }

  async listAlerts(
    page: number,
    limit: number,
    status?: AlertStatus
  ): Promise<{ items: FraudAlertRecord[]; total: number }> {
    const offset = (page - 1) * limit;
    const countRes = await this.pool.query(
      `select count(*)::int as cnt from fraud_alerts where ($1::alert_status is null or status = $1)`,
      [status ?? null]
    );
    const res = await this.pool.query(
      `select * from fraud_alerts where ($1::alert_status is null or status = $1)
       order by created_at desc limit $2 offset $3`,
      [status ?? null, limit, offset]
    );
    return {
      items: res.rows.map((r) => ({
        id: r.id,
        type: r.type,
        severity: r.severity,
        ticketId: r.ticket_id,
        deviceId: r.device_id,
        eventId: r.event_id,
        status: r.status,
        createdAt: new Date(r.created_at).toISOString(),
        resolvedBy: r.resolved_by,
        resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
      })),
      total: countRes.rows[0].cnt,
    };
  }

  async updateAlertStatus(
    id: string,
    status: 'ACKNOWLEDGED' | 'RESOLVED',
    actorId: string
  ): Promise<FraudAlertRecord | null> {
    const res = await this.pool.query(
      `update fraud_alerts
       set status = $1,
           resolved_by = case when $1 = 'RESOLVED' then $2::uuid else resolved_by end,
           resolved_at = case when $1 = 'RESOLVED' then now() else resolved_at end
       where id = $3 returning *`,
      [status, actorId, id]
    );
    if (res.rowCount === 0) return null;
    await this.appendAuditLog(actorId, `ALERT_${status}`, id, {});
    const r = res.rows[0];
    return {
      id: r.id,
      type: r.type,
      severity: r.severity,
      ticketId: r.ticket_id,
      deviceId: r.device_id,
      eventId: r.event_id,
      status: r.status,
      createdAt: new Date(r.created_at).toISOString(),
      resolvedBy: r.resolved_by,
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
    };
  }

  async getDashboardStats(): Promise<DashboardStats> {
    const ticketCounts = await this.pool.query(
      `select count(*)::int as total,
              count(*) filter (where status = 'ACTIVE')::int as active,
              count(*) filter (where status = 'CANCELLED')::int as cancelled
       from tickets`
    );
    const scanCounts = await this.pool.query(
      `select count(*)::int as total,
              count(*) filter (where result in ('VALID','RECHECK','OFFLINE_VERIFIED'))::int as valid
       from verification_logs`
    );
    const alertCounts = await this.pool.query(
      `select count(*)::int as open_alerts from fraud_alerts where status = 'OPEN'`
    );
    const deviceCounts = await this.pool.query(
      `select count(*)::int as total,
              count(*) filter (where status = 'APPROVED')::int as approved
       from registered_devices`
    );
    const daily = await this.pool.query(
      `select to_char(server_time at time zone 'UTC', 'YYYY-MM-DD') as date,
              count(*)::int as total,
              count(*) filter (where result in ('VALID','RECHECK','OFFLINE_VERIFIED'))::int as valid
       from verification_logs group by 1 order by 1 asc`
    );

    const t = ticketCounts.rows[0];
    const s = scanCounts.rows[0];
    return {
      totalTickets: t.total,
      activeTickets: t.active,
      cancelledTickets: t.cancelled,
      totalScans: s.total,
      validScans: s.valid,
      invalidScans: s.total - s.valid,
      openAlerts: alertCounts.rows[0].open_alerts,
      devicesTotal: deviceCounts.rows[0].total,
      devicesApproved: deviceCounts.rows[0].approved,
      dailyScans: daily.rows.map((r) => ({
        date: r.date,
        total: r.total,
        valid: r.valid,
        invalid: r.total - r.valid,
      })),
    };
  }

  async appendAuditLog(
    actorId: string | null,
    action: string,
    target: string | null,
    metadata: Record<string, unknown> = {}
  ): Promise<void> {
    await this.pool.query(
      `insert into audit_logs (actor_id, action, target, metadata) values ($1, $2, $3, $4)`,
      [actorId, action, target, JSON.stringify(metadata)]
    );
  }

  async cleanupExpiredRecords(
    scanCutoffIso: string,
    auditCutoffIso: string
  ): Promise<{
    skipped: boolean;
    detachedFraudAlerts: number;
    deletedVerificationLogs: number;
    deletedAuditLogs: number;
  }> {
    return this.withTx(async (client) => {
      const detachRes = await client.query(
        `update fraud_alerts
         set event_id = null
         where event_id in (
           select event_id from verification_logs where server_time < $1
         )`,
        [scanCutoffIso]
      );
      const delScansRes = await client.query(
        `delete from verification_logs where server_time < $1`,
        [scanCutoffIso]
      );
      const delAuditRes = await client.query(
        `delete from audit_logs where created_at < $1`,
        [auditCutoffIso]
      );

      return {
        skipped: false,
        detachedFraudAlerts: detachRes.rowCount ?? 0,
        deletedVerificationLogs: delScansRes.rowCount ?? 0,
        deletedAuditLogs: delAuditRes.rowCount ?? 0,
      };
    });
  }
}
