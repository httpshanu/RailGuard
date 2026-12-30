import { useEffect, useId, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  consequence: string;
  confirmLabel: string;
  destructive?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  minReasonLength?: number;
  loading?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

export function ConfirmDialog({
  open,
  title,
  consequence,
  confirmLabel,
  destructive = true,
  requireReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Enter reason (minimum 3 characters)',
  minReasonLength = 3,
  loading = false,
  error = null,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const titleId = useId();
  const descId = useId();
  const reasonId = useId();

  useEffect(() => {
    if (!open) {
      setReason('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading, onCancel]);

  if (!open) return null;

  const trimmedReason = reason.trim();
  const reasonInvalid = requireReason && trimmedReason.length < minReasonLength;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div className="w-full max-w-md rounded-[6px] border border-border bg-surface p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] ${
                destructive ? 'bg-signal-red/10 text-signal-red' : 'bg-signal-amber/20 text-ink'
              }`}
            >
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 id={titleId} className="text-base font-semibold text-ink">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close dialog"
            className="rounded-[6px] p-1 text-ink-muted hover:bg-paper hover:text-ink disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p id={descId} className="mt-3 text-sm leading-relaxed text-ink-muted">
          {consequence}
        </p>

        {requireReason && (
          <div className="mt-4">
            <label htmlFor={reasonId} className="block text-xs font-semibold uppercase tracking-wide text-ink">
              {reasonLabel} <span className="text-signal-red">*</span>
            </label>
            <textarea
              id={reasonId}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              disabled={loading}
              className="mt-1.5 w-full rounded-[6px] border border-border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/70 focus:border-navy focus:outline-none"
            />
            {reason.length > 0 && reasonInvalid && (
              <p className="mt-1 text-xs text-signal-red">
                Minimum {minReasonLength} characters required.
              </p>
            )}
          </div>
        )}

        {error && (
          <div role="alert" className="mt-3 rounded-[6px] border border-signal-red/30 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="min-h-10 rounded-[6px] border border-border bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-paper disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading || reasonInvalid}
            onClick={() => onConfirm(trimmedReason)}
            className={`min-h-10 rounded-[6px] px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 ${
              destructive ? 'bg-signal-red hover:bg-signal-red/90' : 'bg-navy hover:bg-navy-hover'
            }`}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
