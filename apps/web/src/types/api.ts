export type Role = 'SUPER_ADMIN' | 'OPERATOR' | 'TTE' | 'SECURITY_ADMIN';

export type TicketStatus = 'ACTIVE' | 'CANCELLED';
export type KeyStatus = 'ACTIVE' | 'RETIRED' | 'REVOKED';
export type DeviceStatus = 'PENDING' | 'APPROVED' | 'BLOCKED';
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

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  role: Role;
  user?: {
    id: string;
    email: string;
    name: string;
    role: Role;
    mfaEnabled?: boolean;
    mustChangePassword?: boolean;
  };
}

export interface MfaSetupResponse {
  secret: string;
  otpauthUri: string;
}

export interface TicketInput {
  passengerName: string;
  bookingRef: string;
  trainNo: string;
  trainName: string;
  source: string;
  destination: string;
  journeyDate: string;
  travelClass: string;
  coach: string;
  seat?: string;
  farePaise: number;
  validFrom: string;
  validUntil: string;
}

export interface Ticket {
  ticketId: string;
  serialNo: string;
  status: TicketStatus;
  passengerRef: string;
  verificationCode: string;
  qr: string;
  issuedAt: string;
  bookingRef?: string;
  trainNo?: string;
  trainName?: string;
  source?: string;
  destination?: string;
  journeyDate?: string;
  travelClass?: string;
  coach?: string;
  seat?: string | null;
  farePaise?: number;
  validFrom?: string;
  validUntil?: string;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  kid?: string;
}

export interface PaginatedTickets {
  items: Ticket[];
  total: number;
  page?: number;
  limit?: number;
}

export interface ScanHistoryItem {
  eventId: string;
  ticketId?: string | null;
  deviceId?: string | null;
  deviceLabel?: string | null;
  checkpointCode: string;
  checkpointType?: 'ENTRY' | 'ONBOARD';
  trainNo?: string | null;
  mode: 'ONLINE' | 'OFFLINE';
  result: ScanResult;
  deviceTime: string;
  serverTime: string;
}

export interface DashboardCounts {
  generated: number;
  verified: number;
  invalid: number;
  duplicate: number;
  cancelled: number;
  pendingSync: number;
}

export interface DailyStat {
  date: string;
  generated?: number;
  verified?: number;
  invalid?: number;
  duplicate?: number;
  total?: number;
}

export interface FraudAlert {
  id: string;
  type: string;
  severity: AlertSeverity;
  ticketId?: string | null;
  serialNo?: string | null;
  deviceId?: string | null;
  deviceLabel?: string | null;
  eventId?: string | null;
  status: AlertStatus;
  createdAt: string;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
}

export interface DashboardResponse {
  counts: DashboardCounts;
  daily: DailyStat[];
  recentAlerts: FraudAlert[];
}

export interface RegisteredDevice {
  id: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  label: string;
  appVersion?: string | null;
  status: DeviceStatus;
  pendingCount: number;
  lastSyncAt?: string | null;
  createdAt: string;
}

export interface KeyMetadata {
  kid: string;
  algorithm: string;
  publicKey: string;
  status: KeyStatus;
  createdAt: string;
  retiredAt?: string | null;
  revokedAt?: string | null;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
  createdAt: string;
}

export interface CreateUserInput {
  email: string;
  name: string;
  role: Role;
  temporaryPassword: string;
}
