import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useLedger, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Card, cx } from '../../components/ui';
import { IncomeExpenseBars } from '../../components/charts';
import { type Comparison, monthlyComparison } from '../../domain/analytics';
import { formatMonthKey } from '../../lib/dates';
import { useDrill } from './useDrill';

/** Income against spending for the last 6 or 12 months, with month-over-month change. */
export function MonthlyComparison({ currency, accountId, categoryId, className }: { currency: string; accountId?: string; categoryId?: string; className?: string }) {
  const snap = useLedger();
  const settings = useSettings();
  const fmt = useFormat();
  const drill = useDrill();
  const [months, setMonths] = useState<6 | 12>(6);
  const today = fmt.today();
  const rows = useMemo(
    () =>
      monthlyComparison(snap.transactions, snap.accounts, {
        currency,
        months,
        today,
        timeZone: settings.timeZone,
        accountIds: accountId ? [accountId] : null,
        categoryIds: categoryId ? [categoryId] : null,
      }),
    [snap.transactions, snap.accounts, currency, months, today, settings.timeZone, accountId, categoryId],
  );
  const money = (v: number) => fmt.money(v, currency);
  const open = (i: number) => rows[i] && drill.month(rows[i], accountId, categoryId, currency);

  const figure = (label: string, value: string, change: Comparison, lowerIsBetter?: boolean) => {
    const good = lowerIsBetter ? change.changeMinor < 0 : change.changeMinor > 0;
    return (
      <span className="min-w-0 sm:text-right">
        <span className="block text-xs text-muted sm:sr-only">{label}</span>
        <span className="tnum block truncate text-sm font-medium">{value}</span>
        <span className={cx('tnum block truncate text-xs', change.changeMinor === 0 ? 'text-muted' : good ? 'text-ok' : 'text-bad')}>
          {change.changeMinor === 0 ? 'No change' : change.changePercent === null ? fmt.money(change.changeMinor, currency, { sign: true, compact: true }) : `${change.changePercent > 0 ? '+' : ''}${change.changePercent}%`}
        </span>
      </span>
    );
  };

  return (
    <Card
      title="Month by month"
      id="monthly-compare"
      className={className}
      actions={
        <div role="group" aria-label="Months shown" className="flex rounded-[10px] bg-surface-2 p-0.5">
          {([6, 12] as const).map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={months === n}
              onClick={() => setMonths(n)}
              className={cx('rounded-lg px-2.5 py-1 text-xs font-medium transition-colors', months === n ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink')}
            >
              {n} months
            </button>
          ))}
        </div>
      }
    >
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <IncomeExpenseBars
          data={rows.map((r) => ({ label: formatMonthKey(r.key), income: r.incomeMinor, spending: r.spendingMinor }))}
          money={money}
          compact={(v) => fmt.money(v, currency, { compact: true })}
          label={`Income and spending, last ${months} months`}
          onSelect={open}
        />
        <div className="min-w-0">
          <div className="hidden grid-cols-[1.2fr_1fr_1fr_1fr_1rem] gap-3 px-2 pb-1 text-xs text-muted sm:grid" aria-hidden>
            <span>Month</span>
            <span className="text-right">Income</span>
            <span className="text-right">Spending</span>
            <span className="text-right">Net</span>
          </div>
          <ul className="divide-y divide-rule" aria-label="Monthly comparison">
            {rows
              .map((r, i) => (
                <li key={r.key}>
                  <button
                    type="button"
                    onClick={() => open(i)}
                    className="grid w-full grid-cols-3 gap-x-3 gap-y-1 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-surface-2 sm:grid-cols-[1.2fr_1fr_1fr_1fr_1rem] sm:items-center"
                  >
                    <span className="col-span-3 text-sm font-semibold sm:col-span-1">
                      {formatMonthKey(r.key)}
                      {r.partial && <span className="ml-1.5 text-xs font-normal text-muted sm:ml-0 sm:block">so far</span>}
                    </span>
                    {figure('Income', money(r.incomeMinor), r.income)}
                    {figure('Spending', money(r.spendingMinor), r.spending, true)}
                    {figure('Net', fmt.money(r.netMinor, currency, { sign: true }), r.net)}
                    <ChevronRight className="size-4 text-muted max-sm:hidden" aria-hidden />
                    <span className="sr-only">View transactions</span>
                  </button>
                </li>
              ))
              .reverse()}
          </ul>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">
        Change is against the month before; a month still running is compared with the same days. Spending is net of refunds. Transfers and adjustments are not counted. {currency} accounts only.
      </p>
    </Card>
  );
}
