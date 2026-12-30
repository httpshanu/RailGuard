import type {
  AdminUser,
  AlertStatus,
  CreateUserInput,
  DashboardResponse,
  DeviceStatus,
  FraudAlert,
  KeyMetadata,
  LoginResponse,
  MfaSetupResponse,
  PaginatedTickets,
  RegisteredDevice,
  Role,
  ScanHistoryItem,
  Ticket,
  TicketInput,
} from '../types/api';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:4000/api/v1';

export class ApiError extends Error {
  status: number;
  code: string;
  requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export const TOKEN_KEY = 'rg_access_token';
export const REFRESH_KEY = 'rg_refresh_token';
export const SESSION_USER_KEY = 'rg_session_user';

let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function request<T>(path: string, options: RequestInit = {}, skipAuth = false): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  if (!skipAuth) {
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && !skipAuth) {
    onUnauthorized?.();
    throw new ApiError(401, 'UNAUTHORIZED', 'Session expired. Sign in again.');
  }

  if (!response.ok) {
    let code = 'HTTP_ERROR';
    let message = `Request failed (${response.status})`;
    let requestId: string | undefined;
    try {
      const errBody = (await response.json()) as {
        code?: string;
        message?: string;
        error?: string;
        requestId?: string;
      };
      code = errBody.code || code;
      message = errBody.message || errBody.error || message;
      requestId = errBody.requestId;
    } catch {
      // Non-JSON error response
    }
    throw new ApiError(response.status, code, message, requestId);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const api = {
  login(email: string, password: string, totpCode?: string): Promise<LoginResponse> {
    return request<LoginResponse>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify(totpCode ? { email, password, totpCode } : { email, password }),
      },
      true,
    );
  },

  loginWithGoogle(idToken: string, totpCode?: string): Promise<LoginResponse> {
    return request<LoginResponse>(
      '/auth/google',
      {
        method: 'POST',
        body: JSON.stringify(totpCode ? { idToken, totpCode } : { idToken }),
      },
      true,
    );
  },

  loginWithFirebase(idToken: string, totpCode?: string): Promise<LoginResponse> {
    return request<LoginResponse>(
      '/auth/firebase',
      {
        method: 'POST',
        body: JSON.stringify(totpCode ? { idToken, totpCode } : { idToken }),
      },
      true,
    );
  },

  register(input: {
    name: string;
    email: string;
    password: string;
    requestedRole: 'TTE' | 'OPERATOR' | 'SECURITY_ADMIN';
  }): Promise<{
    id: string;
    email: string;
    name: string;
    role: string;
    active: boolean;
    message: string;
  }> {
    return request(
      '/auth/register',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
      true,
    );
  },

  setupMfa(): Promise<MfaSetupResponse> {
    return request<MfaSetupResponse>('/auth/mfa/setup', { method: 'POST' });
  },

  enableMfa(totpCode: string): Promise<{ mfaEnabled: boolean }> {
    return request<{ mfaEnabled: boolean }>('/auth/mfa/enable', {
      method: 'POST',
      body: JSON.stringify({ totpCode }),
    });
  },

  changePassword(currentPassword: string, newPassword: string): Promise<{ ok: boolean; mustChangePassword: boolean }> {
    return request<{ ok: boolean; mustChangePassword: boolean }>('/auth/password/change', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  lookupVerificationCode(code: string): Promise<{
    items: Array<{
      ticketId: string;
      serialNo: string;
      status: string;
      passengerRef: string;
      trainNo: string;
      trainName: string;
      source: string;
      destination: string;
      journeyDate: string;
      travelClass: string;
      coach: string;
      seat: string;
      verificationCode: string;
      qrVerified: boolean;
      warning: string;
    }>;
  }> {
    return request(`/verify/lookup?code=${encodeURIComponent(code.trim().toUpperCase())}`);
  },

  getDashboard(params?: { from?: string; to?: string }): Promise<DashboardResponse> {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<DashboardResponse>(`/admin/dashboard${query}`);
  },

  listTickets(params: { q?: string; page?: number; limit?: number; status?: string }): Promise<PaginatedTickets> {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.status && params.status !== 'ALL') qs.set('status', params.status);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<PaginatedTickets>(`/tickets${query}`);
  },

  createTicket(input: TicketInput, idempotencyKey: string): Promise<Ticket> {
    return request<Ticket>('/tickets', {
      method: 'POST',
      headers: {
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(input),
    });
  },

  getTicket(ticketId: string): Promise<Ticket> {
    return request<Ticket>(`/tickets/${encodeURIComponent(ticketId)}`);
  },

  cancelTicket(ticketId: string, reason: string): Promise<Ticket | void> {
    return request<Ticket | void>(`/tickets/${encodeURIComponent(ticketId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },

  async downloadTicketPdf(ticketId: string, format: 'a4' | 'thermal80', serialNo?: string): Promise<void> {
    const token = localStorage.getItem(TOKEN_KEY);
    const response = await fetch(
      `${API_BASE}/tickets/${encodeURIComponent(ticketId)}/pdf?format=${format}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      },
    );

    if (response.status === 401) {
      onUnauthorized?.();
      throw new ApiError(401, 'UNAUTHORIZED', 'Session expired. Sign in again.');
    }

    if (!response.ok) {
      throw new ApiError(response.status, 'PDF_ERROR', `Failed to generate PDF (${response.status})`);
    }

    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `railguard-${serialNo || ticketId}-${format}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  getVerificationHistory(ticketId: string): Promise<{ items: ScanHistoryItem[]; total?: number } | ScanHistoryItem[]> {
    return request<{ items: ScanHistoryItem[]; total?: number } | ScanHistoryItem[]>(
      `/verification/history/${encodeURIComponent(ticketId)}`,
    );
  },

  listAlerts(params?: { status?: string; page?: number; limit?: number }): Promise<{ items: FraudAlert[]; total?: number } | FraudAlert[]> {
    const qs = new URLSearchParams();
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ items: FraudAlert[]; total?: number } | FraudAlert[]>(`/admin/alerts${query}`);
  },

  updateAlertStatus(id: string, status: Exclude<AlertStatus, 'OPEN'>): Promise<FraudAlert> {
    return request<FraudAlert>(`/admin/alerts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  listDevices(): Promise<{ items: RegisteredDevice[] } | RegisteredDevice[]> {
    return request<{ items: RegisteredDevice[] } | RegisteredDevice[]>('/admin/devices');
  },

  updateDeviceStatus(id: string, status: Exclude<DeviceStatus, 'PENDING'>): Promise<RegisteredDevice> {
    return request<RegisteredDevice>(`/admin/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  listKeys(): Promise<{ items: KeyMetadata[] } | KeyMetadata[]> {
    return request<{ items: KeyMetadata[] } | KeyMetadata[]>('/admin/keys');
  },

  rotateKey(): Promise<KeyMetadata> {
    return request<KeyMetadata>('/admin/keys/rotate', {
      method: 'POST',
    });
  },

  revokeKey(kid: string): Promise<KeyMetadata | void> {
    return request<KeyMetadata | void>(`/admin/keys/${encodeURIComponent(kid)}/revoke`, {
      method: 'POST',
    });
  },

  listUsers(): Promise<{ items: AdminUser[] } | AdminUser[]> {
    return request<{ items: AdminUser[] } | AdminUser[]>('/admin/users');
  },

  createUser(input: CreateUserInput): Promise<AdminUser> {
    return request<AdminUser>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateUser(id: string, patch: { role?: Role; active?: boolean }): Promise<AdminUser> {
    return request<AdminUser>(`/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },
};
