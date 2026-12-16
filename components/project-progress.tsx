/** A plain bar for a computed percent. Shows "—" when there is nothing to divide by. */
export function ProgressBar({ label, percent, note }: { label: string; percent: number | null; note: string }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-bold text-primary">{label}</span>
        <span className="font-semibold text-text">{percent === null ? "—" : `${percent}%`}</span>
      </div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? 0}>
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, percent ?? 0)}%` }} />
      </div>
      <p className="mt-1 text-xs text-secondary">{note}</p>
    </div>
  );
}
