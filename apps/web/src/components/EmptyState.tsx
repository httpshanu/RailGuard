import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: ReactNode;
  message: string;
  action?: ReactNode;
}

export function EmptyState({ icon, message, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[6px] border border-border bg-surface px-6 py-12 text-center">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-[6px] bg-paper text-ink-muted">
        {icon}
      </div>
      <p className="text-sm font-medium text-ink">{message}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
