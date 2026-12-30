import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, Search, Ticket as TicketIcon } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { api, ApiError } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';
import type { Ticket } from '../types/api';

const PAGE_SIZE = 20;

export function TicketsPage() {
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Ticket[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listTickets({
        q: submittedQuery || undefined,
        page,
        limit: PAGE_SIZE,
        status: statusFilter,
      });
      setItems(res.items ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load tickets.');
    } finally {
      setLoading(false);
    }
  }, [submittedQuery, page, statusFilter]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setSubmittedQuery(query.trim());
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-navy">Tickets</h1>
          <p className="mt-0.5 text-sm text-ink-muted">Search, inspect, print, and cancel signed tickets.</p>
        </div>
        <Link
          to="/tickets/new"
          className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[6px] bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-navy-hover"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Generate ticket</span>
        </Link>
      </div>

      <form onSubmit={handleSearch} className="flex flex-col gap-2 rounded-[6px] border border-border bg-surface p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <label htmlFor="ticket-search" className="sr-only">
            Search tickets by serial, booking reference, or train
          </label>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
          <input
            id="ticket-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search serial, booking ref, train number, or code..."
            className="w-full rounded-[6px] border border-border bg-paper py-2 pr-3 pl-9 text-sm text-ink placeholder:text-ink-muted/70 focus:border-navy focus:bg-surface focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="ticket-status" className="sr-only">
            Filter by status
          </label>
          <select
            id="ticket-status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none sm:w-40"
          >
            <option value="ALL">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>

        <button
          type="submit"
          className="min-h-9 rounded-[6px] border border-border bg-paper px-4 py-2 text-sm font-medium text-ink hover:bg-border/40"
        >
          Search
        </button>
      </form>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      {!loading && items.length === 0 ? (
        <EmptyState
          icon={<TicketIcon className="h-5 w-5" aria-hidden="true" />}
          message="No tickets yet. Generate one."
          action={
            <Link
              to="/tickets/new"
              className="inline-flex items-center gap-1.5 rounded-[6px] bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-navy-hover"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Generate ticket</span>
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-[6px] border border-border bg-surface">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-paper text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  <th className="px-4 py-3">Serial No</th>
                  <th className="px-4 py-3">Route &amp; Train</th>
                  <th className="px-4 py-3">Journey Date</th>
                  <th className="px-4 py-3">Coach / Seat</th>
                  <th className="px-4 py-3">Passenger</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Issued</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-sm text-ink-muted">
                      Loading tickets...
                    </td>
                  </tr>
                ) : (
                  items.map((ticket) => (
                    <tr key={ticket.ticketId} className="hover:bg-paper/60">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-navy whitespace-nowrap">
                        <Link to={`/tickets/${ticket.ticketId}`} className="hover:underline">
                          {ticket.serialNo}
                        </Link>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-ink">
                          {ticket.source || '—'} → {ticket.destination || '—'}
                        </div>
                        <div className="text-xs text-ink-muted">
                          {ticket.trainNo ? `${ticket.trainNo} · ${ticket.trainName || ''}` : '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-ink whitespace-nowrap">
                        {formatDate(ticket.journeyDate)}
                      </td>
                      <td className="px-4 py-3 text-xs text-ink whitespace-nowrap">
                        {[ticket.travelClass, ticket.coach, ticket.seat].filter(Boolean).join(' / ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-ink whitespace-nowrap">
                        {ticket.passengerRef}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StatusBadge value={ticket.status} />
                      </td>
                      <td className="px-4 py-3 text-xs tabular-nums text-ink-muted whitespace-nowrap">
                        {formatDateTime(ticket.issuedAt)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Link
                          to={`/tickets/${ticket.ticketId}`}
                          className="rounded-[6px] border border-border px-2.5 py-1 text-xs font-medium text-navy hover:bg-paper"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-border bg-paper/50 px-4 py-2.5 text-xs text-ink-muted">
            <span>
              Page {page} of {totalPages} · {total} total
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-[6px] border border-border bg-surface px-2.5 py-1 font-medium text-ink hover:bg-paper disabled:opacity-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => p + 1)}
                className="inline-flex items-center gap-1 rounded-[6px] border border-border bg-surface px-2.5 py-1 font-medium text-ink hover:bg-paper disabled:opacity-50"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
