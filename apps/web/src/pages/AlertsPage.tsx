import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, CheckCheck, RefreshCw } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { api, ApiError } from '../lib/api';
import { formatDateTime, unwrapItems } from '../lib/format';
import type { FraudAlert } from '../types/api';

export function AlertsPage() {
  const { canAccess } = useAuth();
  const [statusFilter, setStatusFilter] = useState('OPEN');
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAlerts({ status: statusFilter, limit: 50 });
      setAlerts(unwrapItems(res));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load alerts.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadAlerts();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadAlerts]);

  const handleStatusChange = async (id: string, status: 'ACKNOWLEDGED' | 'RESOLVED') => {
    setBusyId(id);
    setError(null);
    try {
      await api.updateAlertStatus(id, status);
      await loadAlerts();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update alert status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy">Security Alerts</h1>
          <p className="mt-0.5 text-sm text-ink-muted">Duplicate scans, invalid signatures, and suspicious activity.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            aria-pressed={autoRefresh}
            className={`inline-flex items-center gap-1.5 rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-colors ${
              autoRefresh
                ? 'border-signal-green/40 bg-signal-green/10 text-signal-green'
                : 'border-border bg-surface text-ink-muted hover:bg-paper'
            }`}
          >
            <span className={`h-2 w-2 rounded-full ${autoRefresh ? 'bg-signal-green animate-pulse' : 'bg-ink-muted'}`} aria-hidden="true" />
            <span>{autoRefresh ? 'Live (15s)' : 'Live Off'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadAlerts()}
            disabled={loading}
            aria-label="Refresh alerts"
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>

          <label htmlFor="alert-status-filter" className="text-xs font-medium text-ink-muted">
            Status
          </label>
          <select
            id="alert-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-[6px] border border-border bg-surface px-3 py-1.5 text-sm text-ink focus:border-navy focus:outline-none"
          >
            <option value="OPEN">Open</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="RESOLVED">Resolved</option>
            <option value="ALL">All</option>
          </select>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      {!loading && alerts.length === 0 ? (
        <EmptyState
          icon={<AlertTriangle className="h-5 w-5" aria-hidden="true" />}
          message="No open alerts"
        />
      ) : (
        <div className="overflow-hidden rounded-[6px] border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-paper text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-3">Severity</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Ticket</th>
                  <th className="px-4 py-3">Device</th>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-sm text-ink-muted">
                      Loading alerts...
                    </td>
                  </tr>
                ) : (
                  alerts.map((alert) => (
                    <tr key={alert.id} className="hover:bg-paper/60">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge value={alert.severity} />
                      </td>
                      <td className="px-4 py-3 font-medium text-ink whitespace-nowrap">
                        {alert.type}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-navy whitespace-nowrap">
                        {alert.ticketId && canAccess('tickets') ? (
                          <Link to={`/tickets/${alert.ticketId}`} className="hover:underline">
                            {alert.serialNo || alert.ticketId.slice(0, 8)}
                          </Link>
                        ) : (
                          <span>{alert.serialNo || alert.ticketId?.slice(0, 8) || '—'}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-ink-muted whitespace-nowrap">
                        {alert.deviceLabel || alert.deviceId?.slice(0, 8) || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-ink-muted whitespace-nowrap">
                        {formatDateTime(alert.createdAt)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge value={alert.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {alert.status === 'OPEN' && (
                            <button
                              type="button"
                              disabled={busyId === alert.id}
                              onClick={() => void handleStatusChange(alert.id, 'ACKNOWLEDGED')}
                              className="inline-flex items-center gap-1 rounded-[6px] border border-border bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper disabled:opacity-50"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Acknowledge
                            </button>
                          )}
                          {alert.status !== 'RESOLVED' && (
                            <button
                              type="button"
                              disabled={busyId === alert.id}
                              onClick={() => void handleStatusChange(alert.id, 'RESOLVED')}
                              className="inline-flex items-center gap-1 rounded-[6px] bg-navy px-2.5 py-1 text-xs font-semibold text-white hover:bg-navy-hover disabled:opacity-50"
                            >
                              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Resolve
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
