import type { ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus, Scale } from 'lucide-react';
import { cx } from '../../components/ui';

/**
 * One headline figure. Keeps the `.card` > `p.label` + value `p` shape shared
 * with `Stat`. The wrapper around these is deliberately not a card.
 */
function Figure({ label, icon, value, sub, className, tone }: { label: string; icon: ReactNode; value: string; sub: ReactNode; className?: string; tone?: 'ok' | 'bad' }) {
  return (
    <div className={cx('card animate-enter flex min-w-0 flex-col justify-between gap-1 p-3 sm:p-4', className)}>
      <p className="label flex items-center gap-1.5">
        {icon}
        {label}
      </p>
      {/* Wraps rather than truncates: a cut-off amount is a wrong amount. */}
      <p className={cx('tnum text-lg font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-2xl', tone === 'ok' && 'text-ok', tone === 'bad' && 'text-bad')}>{value}</p>
      <div className="text-xs text-muted">{sub}</div>
    </div>
  );
}

export function Hero(props: {
  balance: string;
  balanceSub: ReactNode;
  onAdd: () => void;
  rangeLabel: string;
  income: string;
  incomeSub: ReactNode;
  spending: string;
  spendingSub: ReactNode;
  net: string;
  netTone?: 'ok' | 'bad';
}) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-[1.6fr_1fr_1fr_1fr]">
      {/* Brand orange with ink text in both themes (about 5.4:1). */}
      <div className="card animate-enter col-span-2 flex min-w-0 flex-col gap-1 !border-transparent !bg-orange p-4 text-[#1c1b1f] sm:p-5 md:col-span-3 xl:col-span-1">
        <p className="label !text-[#1c1b1f]">Total balance</p>
        <p className="tnum text-3xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">{props.balance}</p>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-2">
          <div className="text-xs font-medium">{props.balanceSub}</div>
          <button type="button" onClick={props.onAdd} className="btn btn-sm !border-transparent !bg-[#1c1b1f] !text-white focus-visible:!outline-[#1c1b1f]">
            <Plus className="size-3.5" aria-hidden /> New entry
          </button>
        </div>
      </div>
      <Figure label={`Income · ${props.rangeLabel}`} icon={<ArrowDownLeft className="size-3.5 shrink-0 text-ok" aria-hidden />} value={props.income} sub={props.incomeSub} />
      <Figure label={`Spending · ${props.rangeLabel}`} icon={<ArrowUpRight className="size-3.5 shrink-0 text-orange-text" aria-hidden />} value={props.spending} sub={props.spendingSub} />
      <Figure
        label="Net cash flow"
        icon={<Scale className="size-3.5 shrink-0" aria-hidden />}
        value={props.net}
        tone={props.netTone}
        sub="Income minus spending"
        className="col-span-2 md:col-span-1"
      />
    </div>
  );
}
