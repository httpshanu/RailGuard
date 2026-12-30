import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, REFRESH_KEY, SESSION_USER_KEY, setUnauthorizedHandler, TOKEN_KEY } from '../lib/api';
import type { Role } from '../types/api';

export type NavSection = 'dashboard' | 'tickets' | 'lookup' | 'alerts' | 'devices' | 'keys' | 'users';

export interface SessionUser {
  email: string;
  name?: string;
  role: Role;
  mfaEnabled?: boolean;
  mustChangePassword?: boolean;
}

interface AuthContextValue {
  user: SessionUser | null;
  isAuthenticated: boolean;
  sessionMessage: string | null;
  login: (email: string, password: string, totpCode?: string) => Promise<SessionUser>;
  loginWithGoogle: (idToken: string, totpCode?: string) => Promise<SessionUser>;
  loginWithFirebase: (idToken: string, totpCode?: string) => Promise<SessionUser>;
  logout: (message?: string) => void;
  updateSessionFlags: (patch: { mfaEnabled?: boolean; mustChangePassword?: boolean }) => void;
  clearSessionMessage: () => void;
  canAccess: (section: NavSection) => boolean;
}

const ROLE_ACCESS: Record<Role, NavSection[]> = {
  SUPER_ADMIN: ['dashboard', 'tickets', 'lookup', 'alerts', 'devices', 'keys', 'users'],
  OPERATOR: ['tickets'],
  SECURITY_ADMIN: ['dashboard', 'lookup', 'alerts', 'devices', 'keys'],
  TTE: ['lookup'],
};

export function getDefaultRouteForRole(role?: Role | null): string {
  switch (role) {
    case 'OPERATOR':
      return '/tickets';
    case 'TTE':
      return '/lookup';
    case 'SUPER_ADMIN':
    case 'SECURITY_ADMIN':
    default:
      return '/dashboard';
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);

function loadStoredUser(): SessionUser | null {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const raw = localStorage.getItem(SESSION_USER_KEY);
    if (!token || !raw) return null;
    const parsed = JSON.parse(raw) as SessionUser;
    if (!parsed.email || !parsed.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(() => loadStoredUser());
  const [sessionMessage, setSessionMessage] = useState<string | null>(null);

  const logout = useCallback((message?: string) => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(SESSION_USER_KEY);
    setUser(null);
    if (message) {
      setSessionMessage(message);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout('Session expired. Sign in again.');
    });
  }, [logout]);

  const persistSession = useCallback((res: Awaited<ReturnType<typeof api.login>>, fallbackEmail?: string) => {
    const sessionUser: SessionUser = {
      email: res.user?.email || fallbackEmail || '',
      name: res.user?.name,
      role: res.role,
      mfaEnabled: res.user?.mfaEnabled,
      mustChangePassword: res.user?.mustChangePassword,
    };
    localStorage.setItem(TOKEN_KEY, res.accessToken);
    localStorage.setItem(REFRESH_KEY, res.refreshToken);
    localStorage.setItem(SESSION_USER_KEY, JSON.stringify(sessionUser));
    setSessionMessage(null);
    setUser(sessionUser);
    return sessionUser;
  }, []);

  const login = useCallback(
    async (email: string, password: string, totpCode?: string) => {
      const res = await api.login(email.trim(), password, totpCode?.trim() || undefined);
      return persistSession(res, email.trim());
    },
    [persistSession],
  );

  const loginWithGoogle = useCallback(
    async (idToken: string, totpCode?: string) => {
      const res = await api.loginWithGoogle(idToken, totpCode?.trim() || undefined);
      return persistSession(res);
    },
    [persistSession],
  );

  const loginWithFirebase = useCallback(
    async (idToken: string, totpCode?: string) => {
      const res = await api.loginWithFirebase(idToken, totpCode?.trim() || undefined);
      return persistSession(res);
    },
    [persistSession],
  );

  const updateSessionFlags = useCallback(
    (patch: { mfaEnabled?: boolean; mustChangePassword?: boolean }) => {
      setUser((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...patch };
        localStorage.setItem(SESSION_USER_KEY, JSON.stringify(next));
        return next;
      });
    },
    [],
  );

  const clearSessionMessage = useCallback(() => setSessionMessage(null), []);

  const canAccess = useCallback(
    (section: NavSection) => {
      if (!user) return false;
      return ROLE_ACCESS[user.role]?.includes(section) ?? false;
    },
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      sessionMessage,
      login,
      loginWithGoogle,
      loginWithFirebase,
      logout,
      updateSessionFlags,
      clearSessionMessage,
      canAccess,
    }),
    [
      user,
      sessionMessage,
      login,
      loginWithGoogle,
      loginWithFirebase,
      logout,
      updateSessionFlags,
      clearSessionMessage,
      canAccess,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
