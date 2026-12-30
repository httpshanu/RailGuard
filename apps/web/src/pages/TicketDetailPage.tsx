import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { ArrowLeft, Ban, Download, History, Printer } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { api, ApiError } from '../lib/api';
import { formatDate, formatDateTime, formatFareInr, unwrapItems } from '../lib/format';
import type { ScanHistoryItem, Ticket } from '../types/api';

export function TicketDetailPage() {
  const { ticketId = '' } = useParams<{ ticketId: string }>();
  const { user } = useAuth();

  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [history, setHistory] = useState<ScanHistoryItem[]>([]);
  const [historyNote, setHistoryNote] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<'a4' | 'thermal80' | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const canViewHistory = user?.role === 'SUPER_ADMIN' || user?.role === 'SECURITY_ADMIN';

  const loadTicket = useCallback(async () => {
    if (!ticketId) return;
    setLoading(true);
    setError(null);
    try {
      const t = await api.getTicket(ticketId);
      setTicket(t);

      if (t.qr) {
        const url = await QRCode.toDataURL(t.qr, {
          errorCorrectionLevel: 'M',
          margin: 4,
          width: 200,
          color: { dark: '#14202E', light: '#FFFFFF' },
        });
        setQrDataUrl(url);
      }

      if (canViewHistory) {
        try {
          const histRes = await api.getVerificationHistory(ticketId);
          setHistory(unwrapItems(histRes));
          setHistoryNote(null);
        } catch (histErr) {
          if (histErr instanceof ApiError && histErr.status === 403) {
            setHistoryNote('Scan history is restricted to Security Admin and Super Admin.');
          }
        }
      } else {
        setHistoryNote('Scan history is available to Security Admin and Super Admin.');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load ticket.');
    } finally {
      setLoading(false);
    }
  }, [ticketId, canViewHistory]);

  useEffect(() => {
    void loadTicket();
  }, [loadTicket]);

  const handleDownload = async (format: 'a4' | 'thermal80') => {
    if (!ticket) return;
    setDownloading(format);
    setError(null);
    try {
      await api.downloadTicketPdf(ticket.ticketId, format, ticket.serialNo);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to download PDF.');
    } finally {
      setDownloading(null);
    }
  };

  const handleCancelConfirm = async (reason: string) => {
    if (!ticket) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await api.cancelTicket(ticket.ticketId, reason);
      setCancelOpen(false);
      await loadTicket();
    } catch (err) {
      setCancelError(err instanceof ApiError ? err.message : 'Failed to cancel ticket.');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-ink-muted">Loading ticket...</div>;
  }

  if (error && !ticket) {
    return (
      <div className="space-y-4">
        <Link to="/tickets" className="inline-flex items-center gap-1 text-xs font-medium text-navy hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to tickets
        </Link>
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      </div>
    );
  }

  if (!ticket) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link to="/tickets" className="inline-flex items-center gap-1 text-xs font-medium text-navy hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to tickets
          </Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="font-mono text-xl font-bold text-navy">{ticket.serialNo}</h1>
            <StatusBadge value={ticket.status} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownload('a4')}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[6px] bg-navy px-3.5 py-2 text-xs font-semibold text-white hover:bg-navy-hover disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{downloading === 'a4' ? 'Generating...' : 'Download PDF (A4)'}</span>
          </button>

          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownload('thermal80')}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-[6px] border border-border bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-paper disabled:opacity-60"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{downloading === 'thermal80' ? 'Generating...' : 'Download 80mm Thermal'}</span>
          </button>

          {ticket.status === 'ACTIVE' && (
            <button
              type="button"
              onClick={() => {
                setCancelError(null);
                setCancelOpen(true);
              }}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[6px] bg-signal-red px-3.5 py-2 text-xs font-semibold text-white hover:bg-signal-red/90"
            >
              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cancel ticket</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section aria-label="Signed ticket fields" className="rounded-[6px] border border-border bg-surface p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold text-navy">Signed Ticket Fields</h2>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-ink-muted">Ticket ID</dt>
              <dd className="mt-0.5 break-all font-mono text-xs text-ink">{ticket.ticketId}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Verification Code</dt>
              <dd className="mt-0.5 font-mono text-sm font-semibold text-navy">{ticket.verificationCode}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Passenger Ref</dt>
              <dd className="mt-0.5 font-medium text-ink">{ticket.passengerRef}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Booking Ref</dt>
              <dd className="mt-0.5 font-mono text-ink">{ticket.bookingRef || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Route</dt>
              <dd className="mt-0.5 font-mono font-semibold text-navy">
                {ticket.source || '—'} → {ticket.destination || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Train</dt>
              <dd className="mt-0.5 font-medium text-ink">
                {ticket.trainNo ? `${ticket.trainNo} · ${ticket.trainName || ''}` : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Journey Date</dt>
              <dd className="mt-0.5 text-ink">{formatDate(ticket.journeyDate)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Class / Coach / Seat</dt>
              <dd className="mt-0.5 font-mono text-ink">
                {[ticket.travelClass, ticket.coach, ticket.seat].filter(Boolean).join(' / ') || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Fare</dt>
              <dd className="mt-0.5 tabular-nums text-ink">{formatFareInr(ticket.farePaise)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Valid From</dt>
              <dd className="mt-0.5 text-xs tabular-nums text-ink">{formatDateTime(ticket.validFrom)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Valid Until</dt>
              <dd className="mt-0.5 text-xs tabular-nums text-ink">{formatDateTime(ticket.validUntil)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Issued At</dt>
              <dd className="mt-0.5 text-xs tabular-nums text-ink">{formatDateTime(ticket.issuedAt)}</dd>
            </div>
            {ticket.kid && (
              <div>
                <dt className="text-xs text-ink-muted">Signing Key</dt>
                <dd className="mt-0.5 font-mono text-xs text-ink">{ticket.kid}</dd>
              </div>
            )}
            {ticket.status === 'CANCELLED' && (
              <div className="col-span-2 sm:col-span-3 rounded-[6px] border border-signal-red/30 bg-signal-red/5 p-3">
                <dt className="text-xs font-semibold text-signal-red">Cancellation Details</dt>
                <dd className="mt-1 text-xs text-ink">
                  {ticket.cancelReason || 'Cancelled'} · {formatDateTime(ticket.cancelledAt)}
                </dd>
              </div>
            )}
          </dl>
        </section>

        <section aria-label="Print preview" className="rounded-[6px] border border-border bg-surface p-5">
          <h2 className="text-sm font-semibold text-navy">Print Preview</h2>
          <div className="mt-3 rounded-[6px] border border-dashed border-border bg-paper p-4 text-center">
            <div className="rounded-[4px] bg-navy px-2 py-1 text-[10px] font-bold tracking-wider text-white">
              PROTOTYPE - NOT VALID FOR TRAVEL
            </div>

            <div className="mt-3 text-sm font-bold text-ink">
              {ticket.source || '—'} → {ticket.destination || '—'}
            </div>
            <div className="text-xs text-ink-muted">
              {ticket.trainNo} {ticket.trainName}
            </div>
            <div className="mt-1 font-mono text-xs text-ink">
              {formatDate(ticket.journeyDate)} · {[ticket.travelClass, ticket.coach, ticket.seat].filter(Boolean).join(' / ')}
            </div>

            <div className="my-3 flex justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR code for ticket ${ticket.serialNo}`}
                  className="h-40 w-40 rounded-[4px] border border-border bg-white p-1"
                />
              ) : (
                <div className="flex h-40 w-40 items-center justify-center rounded-[4px] border border-border bg-white text-xs text-ink-muted">
                  QR unavailable
                </div>
              )}
            </div>

            <div className="font-mono text-xs font-semibold text-navy">{ticket.serialNo}</div>
            <div className="mt-0.5 font-mono text-xs text-ink">Code: {ticket.verificationCode}</div>
            <p className="mt-2 text-[11px] leading-snug text-ink-muted">
              Present this QR to the TTE. Carry valid photo ID for inspection.
            </p>
          </div>
        </section>
      </div>

      <section aria-label="Scan history" className="rounded-[6px] border border-border bg-surface p-5">
        <h2 className="mb-3 text-sm font-semibold text-navy">Scan History</h2>
        {historyNote ? (
          <p className="text-xs text-ink-muted">{historyNote}</p>
        ) : history.length === 0 ? (
          <EmptyState
            icon={<History className="h-5 w-5" aria-hidden="true" />}
            message="Not scanned yet"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-paper text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  <th className="px-3 py-2">Result</th>
                  <th className="px-3 py-2">Checkpoint</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2">Device</th>
                  <th className="px-3 py-2">Device Time</th>
                  <th className="px-3 py-2">Server Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {history.map((item) => (
                  <tr key={item.eventId}>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <StatusBadge value={item.result} />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-ink whitespace-nowrap">
                      {item.checkpointCode}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-ink whitespace-nowrap">{item.mode}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-ink-muted whitespace-nowrap">
                      {item.deviceLabel || item.deviceId?.slice(0, 8) || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-xs tabular-nums text-ink whitespace-nowrap">
                      {formatDateTime(item.deviceTime)}
                    </td>
                    <td className="px-3 py-2.5 text-xs tabular-nums text-ink-muted whitespace-nowrap">
                      {formatDateTime(item.serverTime)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel this ticket?"
        consequence={`Ticket ${ticket.serialNo} will be permanently marked CANCELLED and added to the revocation list. Any future online or offline scan will reject it.`}
        confirmLabel="Confirm cancellation"
        destructive
        requireReason
        reasonLabel="Cancellation reason"
        reasonPlaceholder="e.g., Passenger requested cancellation"
        loading={cancelling}
        error={cancelError}
        onCancel={() => setCancelOpen(false)}
        onConfirm={(reason) => void handleCancelConfirm(reason)}
      />
    </div>
  );
}
