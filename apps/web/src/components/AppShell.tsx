import { useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { getDefaultRouteForRole, useAuth, type NavSection } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { SecurityModal } from './SecurityModal';

interface NavItem {
  section: NavSection;
  label: string;
  to: string;
  icon: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  { section: 'dashboard', label: 'Dashboard', to: '/dashboard', icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" /> },
  { section: 'tickets', label: 'Tickets', to: '/tickets', icon: <Ticket className="h-4 w-4" aria-hidden="true" /> },
  { section: 'lookup', label: 'Lookup', to: '/lookup', icon: <Search className="h-4 w-4" aria-hidden="true" /> },
  { section: 'alerts', label: 'Alerts', to: '/alerts', icon: <AlertTriangle className="h-4 w-4" aria-hidden="true" /> },
  { section: 'devices', label: 'Devices', to: '/devices', icon: <Smartphone className="h-4 w-4" aria-hidden="true" /> },
  { section: 'keys', label: 'Keys', to: '/keys', icon: <KeyRound className="h-4 w-4" aria-hidden="true" /> },
  { section: 'users', label: 'Users', to: '/users', icon: <Users className="h-4 w-4" aria-hidden="true" /> },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, canAccess, logout } = useAuth();
  const { theme, cycleTheme } = useTheme();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);

  const themeIcon =
    theme === 'light' ? (
      <Sun className="h-3.5 w-3.5" aria-hidden="true" />
    ) : theme === 'dark' ? (
      <Moon className="h-3.5 w-3.5" aria-hidden="true" />
    ) : (
      <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
    );
  const themeLabel = theme === 'light' ? 'Light' : theme === 'dark' ? 'Dark' : 'System';

  const visibleNav = NAV_ITEMS.filter((item) => canAccess(item.section));

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-navy bg-navy text-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <NavLink to={getDefaultRouteForRole(user?.role)} className="flex items-center gap-2 font-semibold tracking-tight text-white">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-signal-red" aria-hidden="true" />
              <span className="text-base">RailGuard</span>
            </NavLink>

            <nav aria-label="Primary navigation" className="hidden md:flex md:items-center md:gap-1">
              {visibleNav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-white/15 text-white'
                        : 'text-white/80 hover:bg-white/10 hover:text-white'
                    }`
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="hidden items-center gap-3 md:flex">
            {user && (
              <div className="flex items-center gap-2 text-xs">
                <span className="rounded-[6px] bg-white/15 px-2 py-1 font-mono font-medium text-white">
                  {user.role}
                </span>
                <span className="text-white/85">{user.email}</span>
              </div>
            )}
            <button
              type="button"
              onClick={cycleTheme}
              title={`Theme: ${themeLabel} (click to switch)`}
              aria-label={`Switch theme, current: ${themeLabel}`}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/20 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/10"
            >
              {themeIcon}
              <span>{themeLabel}</span>
            </button>
            <button
              type="button"
              onClick={() => setSecurityOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/20 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Security</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/20 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="inline-flex items-center justify-center rounded-[6px] p-2 text-white hover:bg-white/10 md:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileOpen && (
          <div className="border-t border-white/15 px-4 py-3 md:hidden">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {visibleNav.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-2 rounded-[6px] px-3 py-2 text-sm font-medium ${
                      isActive ? 'bg-white/15 text-white' : 'text-white/85 hover:bg-white/10'
                    }`
                  }
                >
                  {item.icon}
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="mt-3 flex items-center justify-between border-t border-white/15 pt-3">
              {user && (
                <div className="text-xs text-white/85">
                  <span className="font-mono font-semibold">{user.role}</span> · {user.email}
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cycleTheme}
                  aria-label={`Switch theme, current: ${themeLabel}`}
                  className="inline-flex items-center gap-1 rounded-[6px] border border-white/20 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/10"
                >
                  {themeIcon}
                  <span>{themeLabel}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    setSecurityOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/20 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Security</span>
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/20 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {user?.mustChangePassword && (
        <div className="border-b border-signal-amber/40 bg-signal-amber/15 px-4 py-2 text-center text-xs font-medium text-ink">
          You are using a temporary password.{' '}
          <button
            type="button"
            onClick={() => setSecurityOpen(true)}
            className="font-semibold text-navy underline"
          >
            Update your password now
          </button>
          .
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">{children}</main>
      <SecurityModal open={securityOpen} onClose={() => setSecurityOpen(false)} />
    </div>
  );
}
