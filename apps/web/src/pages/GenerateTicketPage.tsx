import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { api, ApiError, generateUuid } from '../lib/api';
import { formatFareInr } from '../lib/format';
import type { TicketInput } from '../types/api';

function defaultDateTimeLocal(offsetHours: number): string {
  const d = new Date(Date.now() + offsetHours * 3600_000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function GenerateTicketPage() {
  const navigate = useNavigate();

  const [step, setStep] = useState<'form' | 'review'>('form');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateUuid());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [passengerName, setPassengerName] = useState('');
  const [bookingRef, setBookingRef] = useState('');
  const [trainNo, setTrainNo] = useState('12018');
  const [trainName, setTrainName] = useState('Dehradun Shatabdi');
  const [source, setSource] = useState('DDN');
  const [destination, setDestination] = useState('NDLS');
  const [journeyDate, setJourneyDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [travelClass, setTravelClass] = useState('3A');
  const [coach, setCoach] = useState('B2');
  const [seat, setSeat] = useState('32');
  const [fareRupees, setFareRupees] = useState('1250');
  const [validFrom, setValidFrom] = useState(() => defaultDateTimeLocal(0));
  const [validUntil, setValidUntil] = useState(() => defaultDateTimeLocal(12));

  const validateForm = (): string | null => {
    if (!passengerName.trim()) return 'Passenger name is required.';
    if (!bookingRef.trim()) return 'Booking reference is required.';
    if (!trainNo.trim() || !trainName.trim()) return 'Train number and name are required.';
    if (!source.trim() || !destination.trim()) return 'Source and destination station codes are required.';
    if (source.trim().toUpperCase() === destination.trim().toUpperCase()) {
      return 'Source and destination cannot be the same station.';
    }
    if (!journeyDate) return 'Journey date is required.';
    if (!travelClass.trim() || !coach.trim()) return 'Class and coach are required.';
    const rupees = Number(fareRupees);
    if (Number.isNaN(rupees) || rupees < 0) return 'Fare must be a valid non-negative number.';
    const fromMs = new Date(validFrom).getTime();
    const untilMs = new Date(validUntil).getTime();
    if (Number.isNaN(fromMs) || Number.isNaN(untilMs) || untilMs <= fromMs) {
      return 'Valid-until timestamp must be after valid-from.';
    }
    return null;
  };

  const buildPayload = (): TicketInput => ({
    passengerName: passengerName.trim(),
    bookingRef: bookingRef.trim().toUpperCase(),
    trainNo: trainNo.trim(),
    trainName: trainName.trim(),
    source: source.trim().toUpperCase(),
    destination: destination.trim().toUpperCase(),
    journeyDate,
    travelClass: travelClass.trim().toUpperCase(),
    coach: coach.trim().toUpperCase(),
    seat: seat.trim() ? seat.trim().toUpperCase() : undefined,
    farePaise: Math.round(Number(fareRupees) * 100),
    validFrom: new Date(validFrom).toISOString(),
    validUntil: new Date(validUntil).toISOString(),
  });

  const handleReview = (e: FormEvent) => {
    e.preventDefault();
    const validationError = validateForm();
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setIdempotencyKey(generateUuid());
    setStep('review');
  };

  const handleGenerate = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const ticket = await api.createTicket(buildPayload(), idempotencyKey);
      navigate(`/tickets/${ticket.ticketId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to generate signed ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const payloadPreview = buildPayload();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/tickets" className="inline-flex items-center gap-1 text-xs font-medium text-navy hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to tickets
          </Link>
          <h1 className="mt-1 text-xl font-bold text-navy">Generate Signed Ticket</h1>
        </div>
        <div className="text-xs font-medium text-ink-muted">
          Step {step === 'form' ? '1 of 2 · Journey details' : '2 of 2 · Review & sign'}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-4 py-3 text-sm text-signal-red">
          {error}
        </div>
      )}

      {step === 'form' ? (
        <form onSubmit={handleReview} className="space-y-5 rounded-[6px] border border-border bg-surface p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="gt-passenger" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Passenger Name <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-passenger"
                type="text"
                required
                value={passengerName}
                onChange={(e) => setPassengerName(e.target.value)}
                placeholder="Tarun Upadhyay"
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
              />
              <p className="mt-1 text-xs text-ink-muted">Masked by server; full name is never stored.</p>
            </div>

            <div>
              <label htmlFor="gt-booking" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Booking Ref (PNR) <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-booking"
                type="text"
                required
                value={bookingRef}
                onChange={(e) => setBookingRef(e.target.value)}
                placeholder="PNR8492014"
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="gt-train-no" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Train No <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-train-no"
                type="text"
                required
                value={trainNo}
                onChange={(e) => setTrainNo(e.target.value)}
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 font-mono text-sm text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="gt-train-name" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Train Name <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-train-name"
                type="text"
                required
                value={trainName}
                onChange={(e) => setTrainName(e.target.value)}
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="gt-source" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Source Station <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-source"
                type="text"
                required
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="DDN"
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 font-mono text-sm uppercase text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="gt-dest" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Destination Station <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-dest"
                type="text"
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="NDLS"
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 font-mono text-sm uppercase text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="gt-date" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Journey Date <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-date"
                type="date"
                required
                value={journeyDate}
                onChange={(e) => setJourneyDate(e.target.value)}
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="gt-fare" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Fare (INR) <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-fare"
                type="number"
                min="0"
                step="0.01"
                required
                value={fareRupees}
                onChange={(e) => setFareRupees(e.target.value)}
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm tabular-nums text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 sm:col-span-2">
              <div>
                <label htmlFor="gt-class" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                  Class <span className="text-signal-red">*</span>
                </label>
                <input
                  id="gt-class"
                  type="text"
                  required
                  value={travelClass}
                  onChange={(e) => setTravelClass(e.target.value)}
                  className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 font-mono text-sm uppercase text-ink focus:border-navy focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="gt-coach" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                  Coach <span className="text-signal-red">*</span>
                </label>
                <input
                  id="gt-coach"
                  type="text"
                  required
                  value={coach}
                  onChange={(e) => setCoach(e.target.value)}
                  className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 font-mono text-sm uppercase text-ink focus:border-navy focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="gt-seat" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                  Seat
                </label>
                <input
                  id="gt-seat"
                  type="text"
                  value={seat}
                  onChange={(e) => setSeat(e.target.value)}
                  className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 font-mono text-sm uppercase text-ink focus:border-navy focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="gt-valid-from" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Valid From <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-valid-from"
                type="datetime-local"
                required
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="gt-valid-until" className="block text-xs font-semibold uppercase tracking-wide text-ink">
                Valid Until <span className="text-signal-red">*</span>
              </label>
              <input
                id="gt-valid-until"
                type="datetime-local"
                required
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink focus:border-navy focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <Link
              to="/tickets"
              className="rounded-[6px] border border-border bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-paper"
            >
              Cancel
            </Link>
            <button
              type="submit"
              className="rounded-[6px] bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-navy-hover"
            >
              Review ticket
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4 rounded-[6px] border border-border bg-surface p-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-navy">
            <CheckCircle2 className="h-4 w-4 text-signal-green" aria-hidden="true" />
            <span>Confirm journey details before Ed25519 signing</span>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-[6px] border border-border bg-paper p-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-ink-muted">Passenger</dt>
              <dd className="font-medium text-ink">{payloadPreview.passengerName}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Booking Ref</dt>
              <dd className="font-mono font-medium text-ink">{payloadPreview.bookingRef}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Train</dt>
              <dd className="font-medium text-ink">
                {payloadPreview.trainNo} · {payloadPreview.trainName}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Route</dt>
              <dd className="font-mono font-semibold text-navy">
                {payloadPreview.source} → {payloadPreview.destination}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Journey Date</dt>
              <dd className="font-medium text-ink">{payloadPreview.journeyDate}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Class / Coach / Seat</dt>
              <dd className="font-mono font-medium text-ink">
                {[payloadPreview.travelClass, payloadPreview.coach, payloadPreview.seat].filter(Boolean).join(' / ')}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Fare</dt>
              <dd className="font-medium tabular-nums text-ink">{formatFareInr(payloadPreview.farePaise)}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs text-ink-muted">Idempotency-Key</dt>
              <dd className="font-mono text-xs text-ink-muted">{idempotencyKey}</dd>
            </div>
          </dl>

          <div className="flex items-center justify-between border-t border-border pt-4">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep('form')}
              className="rounded-[6px] border border-border bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-paper disabled:opacity-50"
            >
              Edit details
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleGenerate()}
              className="rounded-[6px] bg-navy px-5 py-2 text-sm font-semibold text-white hover:bg-navy-hover disabled:opacity-60"
            >
              {submitting ? 'Signing & issuing...' : 'Generate ticket'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
