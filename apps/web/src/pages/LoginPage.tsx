import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Ban,
  BarChart3,
  Crown,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  ShieldCheck,
  Ticket,
  TrainFront,
  User,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { getDefaultRouteForRole, useAuth } from '../auth/AuthContext';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { ApiError } from '../lib/api';
import { isFirebaseConfigured, signInWithFirebaseGoogle } from '../lib/firebase';

type RoleOption = {
  id: 'SUPER_ADMIN' | 'OPERATOR' | 'TTE' | 'SECURITY_ADMIN';
  label: string;
  email: string;
  icon: typeof Crown;
};

const ROLE_OPTIONS: RoleOption[] = [
  { id: 'SUPER_ADMIN', label: 'Super Admin', email: 'admin@railguard.dev', icon: Crown },
  { id: 'OPERATOR', label: 'Ticket Operator', email: 'operator@railguard.dev', icon: Ticket },
  { id: 'TTE', label: 'TTE / Inspector', email: 'tte@railguard.dev', icon: UserCheck },
  { id: 'SECURITY_ADMIN', label: 'Security Admin', email: 'security@railguard.dev', icon: ShieldCheck },
];

const FEATURE_PILLS = [
  { label: 'Verify Authentic Tickets', icon: ShieldCheck },
  { label: 'Prevent Duplication', icon: Ban },
  { label: 'Work Offline', icon: WifiOff },
  { label: 'Detect Tampering', icon: BarChart3 },
];

export function LoginPage() {
  const { login, loginWithGoogle, loginWithFirebase, sessionMessage, clearSessionMessage } = useAuth();
  const navigate = useNavigate();

  const [selectedRole, setSelectedRole] = useState<RoleOption['id']>('SUPER_ADMIN');
  const [email, setEmail] = useState('admin@railguard.dev');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [infoNote, setInfoNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSelectRole = (role: RoleOption) => {
    setSelectedRole(role.id);
    setEmail(role.email);
    setError(null);
    setInfoNote(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNote(null);
    clearSessionMessage();

    if (!email.trim() || !password) {
      setError('Please enter both Email ID / Username and Password.');
      return;
    }

    setLoading(true);
    try {
      const loggedInUser = await login(email.trim(), password, mfaRequired ? totpCode : undefined);
      navigate(getDefaultRouteForRole(loggedInUser.role), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'MFA_REQUIRED') {
          setMfaRequired(true);
          setError('Enter the 6-digit TOTP code from your authenticator app.');
        } else {
          setError(err.message);
        }
      } else {
        setError('Unable to reach the authentication service.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleFirebaseGoogleSignIn = async () => {
    setError(null);
    setInfoNote(null);
    clearSessionMessage();
    setLoading(true);
    try {
      const idToken = await signInWithFirebaseGoogle();
      const loggedInUser = await loginWithFirebase(idToken, mfaRequired ? totpCode : undefined);
      navigate(getDefaultRouteForRole(loggedInUser.role), { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'MFA_REQUIRED') {
          setMfaRequired(true);
          setError('Enter the 6-digit TOTP code from your authenticator app, then click Google Sign-In again.');
        } else {
          setError(err.message);
        }
      } else {
        setError(err instanceof Error ? err.message : 'Firebase Google Sign-In failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col justify-between overflow-hidden bg-[#062B61] text-white">
      {/* Background Hero Image + Gradient Overlays */}
      <div
        className="pointer-events-none absolute inset-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: "url('/hero-train.jpg')" }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(105deg, rgba(6,33,76,0.88) 0%, rgba(11,53,114,0.68) 48%, rgba(219,234,254,0.92) 74%, rgba(239,246,255,0.97) 100%)',
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute top-0 left-0 right-0 h-28 bg-gradient-to-b from-white/90 via-white/75 to-transparent"
        aria-hidden="true"
      />

      {/* Top Header */}
      <header className="relative z-10 mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-4 px-6 pt-4 pb-2 text-[#0B2545]">
        <div className="flex flex-wrap items-center gap-5">
          {/* Indian Railways Crest + Title */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border-2 border-[#B3261E] bg-[#B3261E]/10 text-[#B3261E] shadow-xs">
              <TrainFront className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="leading-tight">
              <div className="text-xs font-bold tracking-wide text-[#0B2545]">भारतीय रेल</div>
              <div className="text-sm font-bold text-[#0B2545]">Indian Railways</div>
              <div className="text-[11px] font-medium text-[#475569]">Safety • Service • Progress</div>
            </div>
          </div>

          <div className="hidden h-9 w-px bg-[#0B2545]/20 sm:block" aria-hidden="true" />

          {/* RailGuard Brand */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#0B5ED7] to-[#062B61] text-white shadow-sm ring-2 ring-white">
              <ShieldCheck className="h-6 w-6 text-[#38BDF8]" aria-hidden="true" />
            </div>
            <div className="leading-tight">
              <div className="text-2xl font-extrabold tracking-tight text-[#0B2545]">
                Rail<span className="text-[#0B5ED7]">Guard</span>
              </div>
              <div className="text-xs font-semibold text-[#334155]">
                Secure Tickets. Safe Journeys.
              </div>
            </div>
          </div>
        </div>

        {/* Right Header Badges */}
        <div className="hidden items-center gap-4 md:flex">
          <div className="text-right leading-tight">
            <div className="text-xs font-bold text-[#0B2545]">भारतीय रेल</div>
            <div className="text-xs font-semibold text-[#334155]">Indian Railways</div>
          </div>
          <div className="h-7 w-px bg-[#0B2545]/20" aria-hidden="true" />
          <div className="flex items-center gap-1.5">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-tr from-[#FF9933] via-[#138808] to-[#0B5ED7] text-xs font-bold text-white shadow-xs">
              DI
            </span>
            <div className="leading-tight">
              <div className="text-xs font-bold text-[#0B2545]">Digital India</div>
              <div className="text-[10px] font-medium text-[#475569]">Power To Empower</div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Hero Split */}
      <main className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 grid-cols-1 items-center gap-8 px-6 py-6 lg:grid-cols-12">
        {/* Left Hero Column */}
        <section className="flex flex-col justify-end space-y-5 lg:col-span-7 lg:pt-16">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-[#062B61]/75 px-3 py-1 text-xs font-medium text-[#BAE6FD] backdrop-blur-xs">
            <span className="h-2 w-2 rounded-full bg-[#22C55E]" aria-hidden="true" />
            Ed25519 Cryptographic Ticket Verification Prototype
          </div>

          <h1 className="max-w-xl text-3xl font-extrabold tracking-tight text-white drop-shadow-sm sm:text-4xl lg:text-[42px] lg:leading-[1.12]">
            India&apos;s Railways,
            <br />
            Now More <span className="text-[#38BDF8]">Secure</span>
          </h1>

          <p className="max-w-lg text-sm font-medium text-blue-100/95 sm:text-base">
            Cryptographic Ticket Verification • Offline Support • Fraud Detection
          </p>

          {/* 4 Feature Cards */}
          <div className="grid max-w-xl grid-cols-2 gap-3 pt-2 sm:grid-cols-4">
            {FEATURE_PILLS.map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.label}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-white/20 bg-[#072B61]/70 px-3 py-3.5 text-center shadow-sm backdrop-blur-md"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0EA5E9]/20 text-[#38BDF8]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="text-xs font-semibold leading-snug text-white">
                    {feat.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right Login Card */}
        <section className="flex justify-center lg:col-span-5 lg:justify-end">
          <div className="w-full max-w-md rounded-2xl border border-blue-100 bg-white/95 p-6 text-[#14202E] shadow-2xl backdrop-blur-md sm:p-7">
            <div className="text-center">
              <h2 className="text-2xl font-extrabold tracking-tight text-[#0B2545]">
                Login to <span className="text-[#0B5ED7]">RailGuard</span>
              </h2>
              <p className="mt-1 text-xs font-medium text-[#475569]">
                Access your secure railway ticket system
              </p>
              <div className="my-3 flex items-center justify-center gap-2">
                <span className="h-px w-12 bg-slate-200" aria-hidden="true" />
                <TrainFront className="h-4 w-4 text-[#0B5ED7]" aria-hidden="true" />
                <span className="h-px w-12 bg-slate-200" aria-hidden="true" />
              </div>
            </div>

            {/* 4 Role Selector Cards */}
            <div
              role="radiogroup"
              aria-label="Select staff role"
              className="mb-4 grid grid-cols-4 gap-2"
            >
              {ROLE_OPTIONS.map((role) => {
                const Icon = role.icon;
                const active = selectedRole === role.id;
                return (
                  <button
                    key={role.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleSelectRole(role)}
                    className={`flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 text-center transition-colors ${
                      active
                        ? 'border-[#0B5ED7] bg-[#0B5ED7] text-white shadow-sm'
                        : 'border-slate-200 bg-slate-50 text-[#0B2545] hover:border-[#0B5ED7]/50 hover:bg-blue-50/60'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="text-[11px] font-semibold leading-tight">{role.label}</span>
                  </button>
                );
              })}
            </div>

            {(sessionMessage || error) && (
              <div
                role="alert"
                className="mb-3 rounded-lg border border-[#B3261E]/30 bg-[#B3261E]/10 px-3 py-2 text-xs font-medium text-[#B3261E]"
              >
                {error ?? sessionMessage}
              </div>
            )}

            {infoNote && (
              <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-[#0B2545]">
                {infoNote}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
              <div>
                <label htmlFor="email" className="sr-only">
                  Email ID / Username
                </label>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0B2545]/70"
                    aria-hidden="true"
                  />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email ID / Username"
                    className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50/80 pr-3 pl-10 text-sm text-[#14202E] placeholder:text-slate-400 focus:border-[#0B5ED7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5ED7]/25"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="sr-only">
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0B2545]/70"
                    aria-hidden="true"
                  />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50/80 pr-10 pl-10 text-sm text-[#14202E] placeholder:text-slate-400 focus:border-[#0B5ED7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5ED7]/25"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-slate-500 hover:text-[#0B2545]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {mfaRequired && (
                <div>
                  <label htmlFor="totpCode" className="mb-1 block text-xs font-semibold text-[#0B2545]">
                    Authenticator Code (TOTP)
                  </label>
                  <div className="relative">
                    <ShieldCheck
                      className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0B5ED7]"
                      aria-hidden="true"
                    />
                    <input
                      id="totpCode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={8}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="6-digit TOTP code"
                      className="h-11 w-full rounded-lg border border-[#0B5ED7] bg-blue-50/40 pr-3 pl-10 font-mono text-sm text-[#14202E] placeholder:text-slate-400 focus:border-[#0B5ED7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5ED7]/25"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between text-xs">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-[#334155]">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0B5ED7] focus:ring-[#0B5ED7]"
                  />
                  Remember Me
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setInfoNote(
                      'Prototype account passwords are managed by your Super Admin in Users.'
                    )
                  }
                  className="font-semibold text-[#0B5ED7] hover:underline"
                >
                  Forgot Password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0B5ED7] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#094DB3] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                {loading ? 'Signing in...' : 'Login'}
              </button>
            </form>

            <div className="my-4 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                or
              </span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            {isFirebaseConfigured() ? (
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleFirebaseGoogleSignIn()}
                className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span>Continue with Google (Firebase)</span>
              </button>
            ) : (
              <GoogleSignInButton
                onCredential={(idToken) => {
                  setError(null);
                  setInfoNote(null);
                  clearSessionMessage();
                  setLoading(true);
                  void loginWithGoogle(idToken, mfaRequired ? totpCode : undefined)
                    .then((loggedInUser) => {
                      navigate(getDefaultRouteForRole(loggedInUser.role), { replace: true });
                    })
                    .catch((err) => {
                      if (err instanceof ApiError && err.code === 'MFA_REQUIRED') {
                        setMfaRequired(true);
                        setError('Enter the 6-digit TOTP code from your authenticator app, then click Google Sign-In again.');
                      } else if (err instanceof ApiError) {
                        setError(err.message);
                      } else {
                        setError('Unable to reach the Google authentication service.');
                      }
                    })
                    .finally(() => setLoading(false));
                }}
                onUnconfiguredClick={() =>
                  setInfoNote(
                    'Set VITE_FIREBASE_* (for Firebase Auth) or VITE_GOOGLE_CLIENT_ID in .env to enable Google Sign-In.'
                  )
                }
              />
            )}

            <p className="mt-4 text-center text-xs text-slate-600">
              New staff member?{' '}
              <Link to="/register" className="font-semibold text-[#0B5ED7] hover:underline">
                Request an account
              </Link>
            </p>

            <div className="mt-4 flex items-center justify-center gap-1.5 text-xs font-semibold text-[#1B6E43]">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Secure &amp; Encrypted Connection</span>
            </div>
          </div>
        </section>
      </main>

      {/* Bottom Footer */}
      <footer className="relative z-10 border-t border-white/15 bg-[#06224E]/95 px-6 py-3 text-xs text-blue-100">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-medium">
            <TrainFront className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
            <span>A Safer Rail Network. A Stronger India.</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-blue-100/90">
            <span>About RailGuard</span>
            <span aria-hidden="true">|</span>
            <span>Help</span>
            <span aria-hidden="true">|</span>
            <span>Contact</span>
            <span aria-hidden="true">|</span>
            <span className="font-semibold text-white">Powered by Indian Railways</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
