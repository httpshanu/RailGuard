interface StatusBadgeProps {
  value: string;
}

const BADGE_STYLES: Record<string, string> = {
  // Green (accept / active / resolved / approved)
  ACTIVE: 'bg-signal-green text-white',
  VALID: 'bg-signal-green text-white',
  APPROVED: 'bg-signal-green text-white',
  RESOLVED: 'bg-signal-green text-white',

  // Amber (caution / pending / acknowledged / retired / offline) — always ink text on signal-amber
  OFFLINE_VERIFIED: 'bg-signal-amber text-ink',
  RECHECK: 'bg-signal-amber text-ink',
  SUSPICIOUS: 'bg-signal-amber text-ink',
  UNKNOWN_KEY: 'bg-signal-amber text-ink',
  PENDING: 'bg-signal-amber text-ink',
  ACKNOWLEDGED: 'bg-signal-amber text-ink',
  MEDIUM: 'bg-signal-amber text-ink',
  RETIRED: 'bg-slate-200 text-ink',

  // Red (reject / cancelled / revoked / blocked / critical / high)
  CANCELLED: 'bg-signal-red text-white',
  REVOKED: 'bg-signal-red text-white',
  BLOCKED: 'bg-signal-red text-white',
  CRITICAL: 'bg-signal-red text-white',
  HIGH: 'bg-signal-red text-white',
  OPEN: 'bg-signal-red text-white',
  ALREADY_USED: 'bg-signal-red text-white',
  EXPIRED: 'bg-signal-red text-white',
  NOT_YET_VALID: 'bg-signal-red text-white',
  MALFORMED: 'bg-signal-red text-white',
  INVALID_SIGNATURE: 'bg-signal-red text-white',
  TICKET_NOT_FOUND: 'bg-signal-red text-white',
  MODIFIED_TICKET: 'bg-signal-red text-white',
  KEY_REVOKED: 'bg-signal-red text-white',

  // Neutral
  LOW: 'bg-slate-200 text-ink',
  INACTIVE: 'bg-slate-200 text-ink',
};

export function StatusBadge({ value }: StatusBadgeProps) {
  const style = BADGE_STYLES[value] ?? 'bg-slate-200 text-ink';
  return (
    <span
      className={`inline-flex items-center rounded-[6px] px-2 py-0.5 text-xs font-semibold tracking-wide whitespace-nowrap ${style}`}
    >
      {value.replace(/_/g, ' ')}
    </span>
  );
}
