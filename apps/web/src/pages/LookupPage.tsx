import { useState, type FormEvent } from 'react';
import { AlertTriangle, Search, Smartphone } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { api, ApiError } from '../lib/api';
import { StatusBadge } from '../components/StatusBadge';

type LookupItem = Awaited<ReturnType<typeof api.lookupVerificationCode>>['items'][number];

export function LookupPage() {
  const { user } = useAuth();
  const [code, setCode] = useState('');
  const [items, setItems] = useState<LookupItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const normalized = code.trim().toUpperCase();
    if (!/^[A-Z2-7]{10}$/.test(normalized)) {
      setError('Enter a valid 10-character Base32 verification code (A-Z, 2-7).');
      return;
    }

    setLoading(true);
    try {
      const res = await api.lookupVerificationCode(normalized);
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-navy">Manual Verification Code Lookup</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Online record lookup only. Does not verify the QR signature or record ticket usage.
        </p>
      </div>

      {user?.role === 'TTE' && (
        <div className="flex items-start gap-3 rounded-[6px] border border-navy/20 bg-surface p-4 text-sm text-ink">
          <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-navy" aria-hidden="true" />
          <div>
            <div className="font-semibold text-navy">TTE Mobile App for QR Scanning</div>
            <p className="mt-0.5 text-xs text-ink-muted">
              For camera QR scanning and offline Ed25519 verification, use the RailGuard Android TTE app.
              Use this web console when a printed QR is damaged and you need to inspect the 10-character verification code online.
            </p>
          </div>
        </div>
      )}

      <form
        onSubmit={handleSearch}
        className="flex flex-wrap items-end gap-3 rounded-[6px] border border-border bg-surface p-4"
      >
        <div className="min-w-[240px] flex-1">
          <label htmlFor="lookup-code" className="mb-1 block text-xs font-semibold text-ink">
            10-Character Verification Code
          </label>
          <input
            id="lookup-code"
            type="text"
            maxLength={10}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g. MF2IKYEZLS"
            className="h-10 w-full rounded-[6px] border border-border bg-paper px-3 font-mono text-sm uppercase text-ink focus:border-navy focus:bg-white focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="inline-flex h-10 items-center gap-2 rounded-[6px] bg-navy px-4 text-sm font-semibold text-white hover:bg-navy-hover disabled:opacity-60"
        >
          <Search className="h-4 w-4" aria-hidden="true" />
          <span>{loading ? 'Searching...' : 'Look up'}</span>
        </button>
      </form>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      {items !== null && (
        <div className="space-y-3">
          {items.length === 0 ? (
            <div className="rounded-[6px] border border-border bg-surface p-6 text-center text-sm text-ink-muted">
              No matching ticket found for code <span className="font-mono font-semibold">{code}</span>.
            </div>
          ) : (
            items.map((item) => (
              <div key={item.ticketId} className="rounded-[6px] border border-border bg-surface p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-signal-amber/50 bg-signal-amber/20 px-3 py-2 text-xs font-semibold text-ink">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>QR not verified — manual code lookup only</span>
                  </div>
                  <StatusBadge value={item.status} />
                </div>

                <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-ink-muted">Serial</dt>
                    <dd className="font-mono font-semibold">{item.serialNo}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Passenger Ref</dt>
                    <dd className="font-medium">{item.passengerRef}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Train &amp; Route</dt>
                    <dd className="font-medium">
                      {item.trainNo} · {item.source} → {item.destination}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-muted">Date / Class / Seat</dt>
                    <dd className="font-medium">
                      {item.journeyDate} · {item.travelClass} · {item.coach}/{item.seat || '-'}
                    </dd>
                  </div>
                </dl>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
