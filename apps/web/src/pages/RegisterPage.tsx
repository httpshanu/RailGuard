import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  TrainFront,
  User,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';

type RequestableRole = 'TTE' | 'OPERATOR' | 'SECURITY_ADMIN';

export function RegisterPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [requestedRole, setRequestedRole] = useState<RequestableRole>('TTE');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!email.trim()) {
      setError('Please enter a valid official email address.');
      return;
    }
    if (password.length < 10) {
      setError('Password must be at least 10 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.register({
        name: name.trim(),
        email: email.trim(),
        password,
        requestedRole,
      });
      setSubmittedMessage(res.message);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the registration service.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="relative flex min-h-screen flex-col justify-between bg-[#082B5C] bg-cover bg-center"
      style={{ backgroundImage: "url('/hero-train.jpg')" }}
    >
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#06224E]/90 via-[#082B5C]/70 to-[#06224E]/75"
        aria-hidden="true"
      />

      <header className="relative z-10 flex items-center justify-between px-6 py-4 sm:px-10">
        <Link to="/login" className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/25 backdrop-blur-sm">
            <TrainFront className="h-5 w-5" aria-hidden="true" />
          </div>
          <span className="text-lg font-extrabold tracking-wide text-white">RAILGUARD</span>
        </Link>

        <Link
          to="/login"
          className="rounded-lg border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-white/20"
        >
          Back to Login
        </Link>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-6 py-8 lg:px-10">
        <section aria-label="Staff Registration" className="w-full max-w-[440px]">
          <div className="rounded-2xl bg-white p-6 shadow-2xl ring-1 ring-black/10 sm:p-8">
            <div className="mb-5 text-center">
              <h1 className="text-xl font-extrabold tracking-tight text-[#0B2545]">
                Request Staff Account
              </h1>
              <p className="mt-1 text-xs text-slate-500">
                New accounts require Super Admin approval before sign-in.
              </p>
            </div>

            {submittedMessage ? (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#1B6E43]/10 text-[#1B6E43]">
                  <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="rounded-lg border border-[#1B6E43]/30 bg-[#1B6E43]/10 px-4 py-3 text-sm text-[#14202E]">
                  {submittedMessage}
                </div>
                <p className="text-xs text-slate-500">
                  Registered email: <span className="font-mono font-semibold text-[#0B2545]">{email}</span>
                </p>
                <Link
                  to="/login"
                  className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-[#0B5ED7] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#094DB3]"
                >
                  Return to Login
                </Link>
              </div>
            ) : (
              <>
                {error && (
                  <div
                    role="alert"
                    className="mb-4 rounded-lg border border-[#B3261E]/30 bg-[#B3261E]/10 px-3 py-2.5 text-xs font-medium text-[#B3261E]"
                  >
                    {error}
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
                  <div>
                    <label htmlFor="reg-name" className="sr-only">
                      Full Name
                    </label>
                    <div className="relative">
                      <User
                        className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0B2545]/70"
                        aria-hidden="true"
                      />
                      <input
                        id="reg-name"
                        type="text"
                        autoComplete="name"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Full Name"
                        className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50/80 pr-3 pl-10 text-sm text-[#14202E] placeholder:text-slate-400 focus:border-[#0B5ED7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5ED7]/25"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-email" className="sr-only">
                      Official Email
                    </label>
                    <div className="relative">
                      <Mail
                        className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0B2545]/70"
                        aria-hidden="true"
                      />
                      <input
                        id="reg-email"
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="Official Email Address"
                        className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50/80 pr-3 pl-10 text-sm text-[#14202E] placeholder:text-slate-400 focus:border-[#0B5ED7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5ED7]/25"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-role" className="mb-1 block text-xs font-semibold text-[#0B2545]">
                      Requested Role
                    </label>
                    <div className="relative">
                      <UserCheck
                        className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0B2545]/70"
                        aria-hidden="true"
                      />
                      <select
                        id="reg-role"
                        value={requestedRole}
                        onChange={(e) => setRequestedRole(e.target.value as RequestableRole)}
                        className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50/80 pr-3 pl-10 text-sm text-[#14202E] focus:border-[#0B5ED7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5ED7]/25"
                      >
                        <option value="TTE">TTE (Travelling Ticket Examiner)</option>
                        <option value="OPERATOR">OPERATOR (Ticket Issuance)</option>
                        <option value="SECURITY_ADMIN">SECURITY_ADMIN (Alerts &amp; Keys)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-password" className="sr-only">
                      Password
                    </label>
                    <div className="relative">
                      <Lock
                        className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0B2545]/70"
                        aria-hidden="true"
                      />
                      <input
                        id="reg-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Password (min. 10 characters)"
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

                  <div>
                    <label htmlFor="reg-confirm" className="sr-only">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Lock
                        className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#0B2545]/70"
                        aria-hidden="true"
                      />
                      <input
                        id="reg-confirm"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        required
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Confirm Password"
                        className="h-11 w-full rounded-lg border border-slate-200 bg-slate-50/80 pr-3 pl-10 text-sm text-[#14202E] placeholder:text-slate-400 focus:border-[#0B5ED7] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5ED7]/25"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0B5ED7] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#094DB3] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    {loading ? 'Submitting Request...' : 'Submit Registration'}
                  </button>
                </form>

                <p className="mt-4 text-center text-xs text-slate-600">
                  Already have an approved account?{' '}
                  <Link to="/login" className="font-semibold text-[#0B5ED7] hover:underline">
                    Sign in
                  </Link>
                </p>
              </>
            )}

            <div className="mt-4 flex items-center justify-center gap-1.5 text-xs font-semibold text-[#1B6E43]">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Role-Gated Admin Approval</span>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
