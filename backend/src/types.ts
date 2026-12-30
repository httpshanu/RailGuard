export type Role = 'SUPER_ADMIN' | 'OPERATOR' | 'TTE' | 'SECURITY_ADMIN';

export type TicketStatus = 'ACTIVE' | 'CANCELLED';
export type KeyStatus = 'ACTIVE' | 'RETIRED' | 'REVOKED';
export type DeviceStatus = 'PENDING' | 'APPROVED' | 'BLOCKED';
export type ScanMode = 'ONLINE' | 'OFFLINE';
export type CheckpointType = 'ENTRY' | 'ONBOARD';
export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
export type AlertSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type ScanResult =
  | 'VALID'
  | 'OFFLINE_VERIFIED'
  | 'RECHECK'
  | 'ALREADY_USED'
  | 'SUSPICIOUS'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'NOT_YET_VALID'
  | 'MALFORMED'
  | 'INVALID_SIGNATURE'
  | 'TICKET_NOT_FOUND'
  | 'MODIFIED_TICKET'
  | 'UNKNOWN_KEY'
  | 'KEY_REVOKED';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
  active: boolean;
  createdAt: string;
  mfaEnabled?: boolean;
  mfaSecret?: string | null;
  mustChangePassword?: boolean;
}

export interface CryptographicKeyRecord {
  kid: string;
  algorithm: 'Ed25519';
  publicKey: string; // 32-byte hex
  encryptedPrivateKey: Buffer | null;
  iv: Buffer | null;
  authTag: Buffer | null;
  status: KeyStatus;
  createdAt: string;
  retiredAt: string | null;
  revokedAt: string | null;
}

export interface TicketRecord {
  id: string;
  serialNo: string;
  bookingRef: string;
  passengerRef: string;
  trainNo: string;
  trainName: string;
  sourceCode: string;
  destinationCode: string;
  journeyDate: string; // YYYY-MM-DD
  travelClass: string;
  coach: string;
  seat: string;
  farePaise: number;
  status: TicketStatus;
  validFrom: string; // ISO
  validUntil: string; // ISO
  issuedAt: string; // ISO
  cancelledAt: string | null;
  cancelReason: string | null;
  createdBy: string;
  idempotencyKey: string | null;
  requestHash: string | null;
}

export interface TicketSignatureRecord {
  ticketId: string;
  kid: string;
  payload: string;
  payloadHash: string;
  signature: string;
  verificationCode: string;
  createdAt: string;
}

export interface TicketWithSignature {
  ticket: TicketRecord;
  sig: TicketSignatureRecord;
}

export interface CheckpointRecord {
  code: string;
  name: string;
  type: CheckpointType;
  stationCode: string | null;
}

export interface RegisteredDeviceRecord {
  id: string;
  userId: string;
  label: string;
  appVersion: string | null;
  status: DeviceStatus;
  pendingCount: number;
  lastSyncAt: string | null;
  createdAt: string;
}

export interface VerificationLogRecord {
  eventId: string;
  ticketId: string | null;
  claimedTicketId: string | null;
  deviceId: string | null;
  userId: string;
  checkpointCode: string;
  checkpointType: CheckpointType;
  trainNo: string | null;
  mode: ScanMode;
  result: ScanResult;
  deviceTime: string;
  serverTime: string;
}

export interface TicketUsageRecord {
  ticketId: string;
  firstUsedAt: string;
  lastUsedAt: string;
  useCount: number;
  lastDeviceId: string | null;
  lastCheckpointCode: string;
}

export interface FraudAlertRecord {
  id: string;
  type: string;
  severity: AlertSeverity;
  ticketId: string | null;
  deviceId: string | null;
  eventId: string | null;
  status: AlertStatus;
  createdAt: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
}

export interface SyncEventRecord {
  batchId: string;
  deviceId: string;
  received: number;
  accepted: number;
  duplicates: number;
  rejected: number;
  createdAt: string;
}

export interface AuditLogRecord {
  id: number;
  actorId: string | null;
  action: string;
  target: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}
