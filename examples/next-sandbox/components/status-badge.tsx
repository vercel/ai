'use client';

const STATUS_STYLES: Record<string, string> = {
  running: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  starting: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  stopping: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  stopped: 'bg-zinc-100 text-zinc-700 ring-zinc-500/20',
  failed: 'bg-red-50 text-red-700 ring-red-600/20',
  'not-found': 'bg-zinc-100 text-zinc-500 ring-zinc-400/20',
  'not-created': 'bg-zinc-100 text-zinc-500 ring-zinc-400/20',
};

export function StatusBadge({ status }: { status: string }) {
  const classes =
    STATUS_STYLES[status] ?? 'bg-zinc-100 text-zinc-700 ring-zinc-500/20';

  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-xs font-medium ring-1 ring-inset ${classes}`}
    >
      {status}
    </span>
  );
}
