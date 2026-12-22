import type { ReactNode } from 'react';
import { cx } from '../../components/ui';

const TONE = { blue: 'var(--blue)', warn: 'var(--warn)', bad: 'var(--bad)', ok: 'var(--ok)', orange: 'var(--orange)' };

/** Progress bar with an optional marker showing how much of the period has passed. */
export function Meter({ value, tone, marker, label }: { value: number; tone: keyof typeof TONE; marker?: number; label: string }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div className="relative">
      <div
        className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2"
        role="progressbar"
        aria-label={label}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${pct}%`, background: TONE[tone] }} />
      </div>
      {marker !== undefined && (
        <span aria-hidden title="Today" className="absolute -top-1 h-[18px] w-0.5 -translate-x-1/2 rounded-full bg-ink" style={{ left: `${marker}%` }} />
      )}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="mb-4 inline-flex gap-1 rounded-[10px] bg-surface-2 p-1">
      {items.map((it) => (
        <button
          key={it.value}
          type="button"
          aria-pressed={value === it.value}
          onClick={() => onChange(it.value)}
          className={cx('rounded-lg px-3 py-1 text-sm transition-colors', value === it.value ? 'bg-surface font-medium text-ink shadow-sm' : 'text-muted hover:text-ink')}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}
