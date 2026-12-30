import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, KeyRound, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { api, ApiError } from '../lib/api';

interface SecurityModalProps {
  open: boolean;
  onClose: () => void;
}

export function SecurityModal({ open, onClose }: SecurityModalProps) {
  const { user, updateSessionFlags } = useAuth();
  const [tab, setTab] = useState<'mfa' | 'password'>('mfa');

  // MFA state
  const [secret, setSecret] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [mfaMsg, setMfaMsg] = useState<string | null>(null);
  const [mfaErr, setMfaErr] = useState<string | null>(null);
  const [mfaBusy, setMfaBusy] = useState(false);

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setMfaErr(null);
      setMfaMsg(null);
      setPwdErr(null);
      setPwdMsg(null);
    } else if (user?.mustChangePassword) {
      setTab('password');
    }
  }, [open, user?.mustChangePassword]);

  if (!open || !user) return null;

  const handleStartMfa = async () => {
    setMfaErr(null);
    setMfaMsg(null);
    setMfaBusy(true);
    try {
      const setup = await api.setupMfa();
      setSecret(setup.secret);
      const url = await QRCode.toDataURL(setup.otpauthUri, { width: 180, margin: 1 });
      setQrDataUrl(url);
    } catch (err) {
      setMfaErr(err instanceof ApiError ? err.message : 'Unable to start MFA setup.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleEnableMfa = async (e: FormEvent) => {
    e.preventDefault();
    setMfaErr(null);
    setMfaMsg(null);
    if (!totpCode.trim()) {
      setMfaErr('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setMfaBusy(true);
    try {
      await api.enableMfa(totpCode.trim());
      updateSessionFlags({ mfaEnabled: true });
      setMfaMsg('Two-factor authentication is now enabled for your account.');
      setSecret(null);
      setQrDataUrl(null);
      setTotpCode('');
    } catch (err) {
      setMfaErr(err instanceof ApiError ? err.message : 'Failed to verify TOTP code.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwdErr(null);
    setPwdMsg(null);

    if (!currentPassword || newPassword.length < 10) {
      setPwdErr('New password must be at least 10 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdErr('New password and confirmation do not match.');
      return;
    }

    setPwdBusy(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      updateSessionFlags({ mustChangePassword: false });
      setPwdMsg('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwdErr(err instanceof ApiError ? err.message : 'Failed to update password.');
    } finally {
      setPwdBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="security-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4"
    >
      <div className="w-full max-w-md rounded-[6px] border border-border bg-surface p-5 text-ink shadow-xl">
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-navy" aria-hidden="true" />
            <h2 id="security-modal-title" className="text-base font-semibold text-navy">
              Account Security
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close security modal"
            className="rounded-[6px] p-1 text-ink-muted hover:bg-paper hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 flex gap-2 border-b border-border pb-3">
          <button
            type="button"
            onClick={() => setTab('mfa')}
            className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-semibold ${
              tab === 'mfa' ? 'bg-navy text-white' : 'bg-paper text-ink hover:bg-slate-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Two-Factor Auth (TOTP)
          </button>
          <button
            type="button"
            onClick={() => setTab('password')}
            className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-semibold ${
              tab === 'password' ? 'bg-navy text-white' : 'bg-paper text-ink hover:bg-slate-200'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            Change Password
          </button>
        </div>

        {tab === 'mfa' && (
          <div className="mt-4 space-y-3">
            {mfaErr && (
              <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
                {mfaErr}
              </div>
            )}
            {mfaMsg && (
              <div className="flex items-center gap-2 rounded-[6px] border border-signal-green/30 bg-signal-green/10 px-3 py-2 text-xs font-medium text-signal-green">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{mfaMsg}</span>
              </div>
            )}

            {user.mfaEnabled && !secret ? (
              <div className="rounded-[6px] border border-signal-green/30 bg-signal-green/10 p-3 text-xs text-signal-green">
                Two-factor authentication (TOTP) is <strong>active</strong> on {user.email}.
              </div>
            ) : !secret ? (
              <div className="space-y-3">
                <p className="text-xs text-ink-muted">
                  Protect your RailGuard account with an authenticator app (Google Authenticator, Authy, or 1Password).
                </p>
                <button
                  type="button"
                  disabled={mfaBusy}
                  onClick={handleStartMfa}
                  className="rounded-[6px] bg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-navy-hover disabled:opacity-60"
                >
                  {mfaBusy ? 'Generating...' : 'Setup 2FA'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleEnableMfa} className="space-y-3">
                <p className="text-xs text-ink-muted">
                  Scan this QR code in your authenticator app or enter the secret key manually:
                </p>
                {qrDataUrl && (
                  <div className="flex justify-center rounded-[6px] border border-border bg-white p-3">
                    <img src={qrDataUrl} alt="TOTP Authenticator QR Code" className="h-40 w-40" />
                  </div>
                )}
                <div className="rounded-[6px] border border-border bg-paper px-3 py-2 font-mono text-xs break-all">
                  {secret}
                </div>
                <div>
                  <label htmlFor="mfa-totp-code" className="mb-1 block text-xs font-medium">
                    Verification Code (6 digits)
                  </label>
                  <input
                    id="mfa-totp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="123456"
                    className="h-10 w-full rounded-[6px] border border-border bg-white px-3 font-mono text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={mfaBusy}
                  className="w-full rounded-[6px] bg-signal-green px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {mfaBusy ? 'Verifying...' : 'Verify & Enable 2FA'}
                </button>
              </form>
            )}
          </div>
        )}

        {tab === 'password' && (
          <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
            {pwdErr && (
              <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
                {pwdErr}
              </div>
            )}
            {pwdMsg && (
              <div className="flex items-center gap-2 rounded-[6px] border border-signal-green/30 bg-signal-green/10 px-3 py-2 text-xs font-medium text-signal-green">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{pwdMsg}</span>
              </div>
            )}
            <div>
              <label htmlFor="cur-pwd" className="mb-1 block text-xs font-medium">
                Current Password
              </label>
              <input
                id="cur-pwd"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                className="h-10 w-full rounded-[6px] border border-border bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="new-pwd" className="mb-1 block text-xs font-medium">
                New Password (min 10 characters)
              </label>
              <input
                id="new-pwd"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={10}
                className="h-10 w-full rounded-[6px] border border-border bg-white px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="conf-pwd" className="mb-1 block text-xs font-medium">
                Confirm New Password
              </label>
              <input
                id="conf-pwd"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={10}
                className="h-10 w-full rounded-[6px] border border-border bg-white px-3 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={pwdBusy}
              className="w-full rounded-[6px] bg-navy px-4 py-2 text-xs font-semibold text-white hover:bg-navy-hover disabled:opacity-60"
            >
              {pwdBusy ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
