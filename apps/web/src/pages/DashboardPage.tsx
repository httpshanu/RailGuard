import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BarChart3, Calendar, RefreshCw } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { api, ApiError } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';
import type { DashboardResponse } from '../types/api';

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function DashboardPage() {
  const { canAccess } = useAuth();
  const [fromDate, setFromDate] = useState(() => isoDaysAgo(6));
  const [toDate, setToDate] = useState(() => isoDaysAgo(0));
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard({ from: fromDate, to: toDate });
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load dashboard statistics.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadDashboard();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadDashboard]);

  const counts = data?.counts ?? {
    generated: 0,
    verified: 0,
    invalid: 0,
    duplicate: 0,
    cancelled: 0,
    pendingSync: 0,
  };

  const daily = useMemo(() => data?.daily ?? [], [data]);
  const recentAlerts = data?.recentAlerts ?? [];

  const maxDailyTotal = useMemo(() => {
    let max = 0;
    for (const d of daily) {
      const total = d.total ?? (d.verified ?? 0) + (d.invalid ?? 0) + (d.duplicate ?? 0) + (d.generated ?? 0);
      if (total > max) max = total;
    }
    return max || 1;
  }, [daily]);

  const hasAnyScans = useMemo(() => {
    if (daily.length === 0) return false;
    return daily.some(
      (d) => (d.total ?? (d.verified ?? 0) + (d.invalid ?? 0) + (d.duplicate ?? 0)) > 0,
    );
  }, [daily]);

  const kpiCards = [
    { label: 'Generated', value: counts.generated, accent: 'border-l-navy' },
    { label: 'Verified', value: counts.verified, accent: 'border-l-signal-green' },
    { label: 'Invalid', value: counts.invalid, accent: 'border-l-signal-red' },
    { label: 'Duplicate', value: counts.duplicate, accent: 'border-l-signal-red' },
    { label: 'Cancelled', value: counts.cancelled, accent: 'border-l-ink-muted' },
    { label: 'Pending Sync', value: counts.pendingSync, accent: 'border-l-signal-amber' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy">Operations Dashboard</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Ticket issuance, verification outcomes, and offline sync status.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="dash-from" className="block text-xs font-medium text-ink-muted">
              From
            </label>
            <div className="relative mt-1">
              <Calendar className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <input
                id="dash-from"
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-[6px] border border-border bg-surface py-1.5 pr-2.5 pl-8 text-xs font-medium text-ink focus:border-navy focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="dash-to" className="block text-xs font-medium text-ink-muted">
              To
            </label>
            <div className="relative mt-1">
              <Calendar className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <input
                id="dash-to"
                type="date"
                value={toDate}
                min={fromDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-[6px] border border-border bg-surface py-1.5 pr-2.5 pl-8 text-xs font-medium text-ink focus:border-navy focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setFromDate(isoDaysAgo(6));
              setToDate(isoDaysAgo(0));
            }}
            className="rounded-[6px] border border-border bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-paper"
          >
            Last 7d
          </button>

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
            onClick={() => void loadDashboard()}
            disabled={loading}
            aria-label="Refresh dashboard"
            className="inline-flex items-center gap-1.5 rounded-[6px] bg-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-navy-hover disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      <section aria-label="Key metrics" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className={`rounded-[6px] border border-border border-l-4 ${card.accent} bg-surface p-4`}
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{card.label}</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-ink">
              {loading && !data ? '—' : card.value.toLocaleString('en-IN')}
            </p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section
          aria-label="Daily scan activity"
          className="rounded-[6px] border border-border bg-surface p-4 lg:col-span-2"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-navy">Daily Verification Activity</h2>
            <div className="flex items-center gap-3 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-signal-green" aria-hidden="true" />
                Verified
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-[2px] bg-signal-red" aria-hidden="true" />
                Invalid / Duplicate
              </span>
            </div>
          </div>

          {!loading && !hasAnyScans ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
              message="No scans in this period"
            />
          ) : (
            <div className="overflow-x-auto">
              <svg
                role="img"
                aria-label="Daily verification bar chart"
                viewBox={`0 0 ${Math.max(daily.length * 64, 320)} 190`}
                className="h-48 w-full min-w-[320px]"
              >
                <line x1="0" y1="150" x2={Math.max(daily.length * 64, 320)} y2="150" stroke="#d8e0ea" strokeWidth="1" />
                {daily.map((day, idx) => {
                  const verified = day.verified ?? 0;
                  const flagged = (day.invalid ?? 0) + (day.duplicate ?? 0);
                  const total = day.total ?? verified + flagged;
                  const barHeight = Math.round((total / maxDailyTotal) * 125);
                  const verifiedHeight = total > 0 ? Math.round((verified / total) * barHeight) : 0;
                  const flaggedHeight = Math.max(0, barHeight - verifiedHeight);
                  const x = idx * 64 + 16;

                  return (
                    <g key={day.date}>
                      <title>{`${formatDate(day.date)}: ${verified} verified, ${flagged} invalid/duplicate`}</title>
                      {verifiedHeight > 0 && (
                        <rect
                          x={x}
                          y={150 - verifiedHeight}
                          width="32"
                          height={verifiedHeight}
                          rx="2"
                          fill="#1B6E43"
                        />
                      )}
                      {flaggedHeight > 0 && (
                        <rect
                          x={x}
                          y={150 - verifiedHeight - flaggedHeight}
                          width="32"
                          height={flaggedHeight}
                          rx="2"
                          fill="#B3261E"
                        />
                      )}
                      <text
                        x={x + 16}
                        y="168"
                        textAnchor="middle"
                        className="fill-ink-muted text-[10px]"
                      >
                        {day.date.slice(5)}
                      </text>
                      <text
                        x={x + 16}
                        y={Math.max(12, 144 - barHeight)}
                        textAnchor="middle"
                        className="fill-ink text-[10px] font-semibold"
                      >
                        {total > 0 ? total : ''}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </section>

        <section aria-label="Recent alerts" className="rounded-[6px] border border-border bg-surface p-4">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-navy">Recent Alerts</h2>
            {canAccess('alerts') && (
              <Link to="/alerts" className="text-xs font-medium text-navy hover:underline">
                View all
              </Link>
            )}
          </div>

          {recentAlerts.length === 0 ? (
            <EmptyState
              icon={<AlertTriangle className="h-5 w-5" aria-hidden="true" />}
              message="No open alerts"
            />
          ) : (
            <ul className="divide-y divide-border">
              {recentAlerts.slice(0, 6).map((alert) => (
                <li key={alert.id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">{alert.type}</span>
                    <StatusBadge value={alert.severity} />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-xs text-ink-muted">
                    <span className="font-mono">{alert.serialNo || alert.ticketId?.slice(0, 8) || '—'}</span>
                    <span>{formatDateTime(alert.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
