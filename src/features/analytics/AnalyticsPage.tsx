import { useMemo, useState } from 'react';
import { ChartColumn } from 'lucide-react';
import { useEditor, useRange } from '../../app/AppContexts';
import { useDerived, useLedger, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Card, EmptyState, Field, PageHeader, Select, Stat } from '../../components/ui';
import { BalanceLine, CashFlowArea, HBarList, IncomeExpenseBars } from '../../components/charts';
import {
  type Granularity,
  autoGranularity,
  averageDailySpending,
  cashFlowSeries,
  compare,
  flowTransactions,
  incomeBySource,
  largestExpenses,
  rangeDays,
  recurringSplit,
  spendingByCategory,
  spendingByMerchant,
  summariseFlows,
} from '../../domain/analytics';
import { accountBalance, balanceHistory } from '../../domain/ledger';
import { RANGE_LABELS, addMonths, eachDay, formatMonthKey } from '../../lib/dates';
import { TxListItem } from '../transactions/TxBits';

export default function AnalyticsPage() {
  const snap = useLedger();
  const settings = useSettings();
  const { accountsById, categoriesById } = useDerived();
  const { range, previous, preset } = useRange();
  const editor = useEditor();
  const fmt = useFormat();
  const currencies = useMemo(() => [...new Set(snap.accounts.map((a) => a.currency))].sort(), [snap.accounts]);
  const [currency, setCurrency] = useState(settings.currency);
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [gran, setGran] = useState<Granularity | 'auto'>('auto');
  const tz = settings.timeZone;
  const money = (v: number) => fmt.money(v, currency);
  const compact = (v: number) => fmt.money(v, currency, { compact: true });

  const a = useMemo(() => {
    const filter = { currency, range, accountIds: accountId ? [accountId] : null, categoryIds: categoryId ? [categoryId] : null };
    const flows = flowTransactions(snap.transactions, snap.accounts, filter);
    const summary = summariseFlows(flows);
    const prevFlows = previous ? flowTransactions(snap.transactions, snap.accounts, { ...filter, range: previous }) : [];
    const prev = previous ? summariseFlows(prevFlows) : null;
    const span = rangeDays(range, flows, tz);
    const g = gran === 'auto' ? autoGranularity(span.from, span.to) : gran;
    const label = (k: string) => (g === 'month' ? formatMonthKey(k) : fmt.dayKey(k).replace(/ \d{4}$/, ''));
    const series = cashFlowSeries(flows, range, g, tz).map((p) => ({ label: label(p.key), income: p.incomeMinor, spending: p.spendingMinor, net: p.netMinor }));
    const monthly = cashFlowSeries(flows, range, 'month', tz).map((p) => ({ label: formatMonthKey(p.key), net: p.netMinor }));
    const cats = spendingByCategory(flows, snap.transactions, snap.categories);
    const prevCats = new Map(spendingByCategory(prevFlows, snap.transactions, snap.categories).map((b) => [b.key, b.valueMinor]));
    const accounts = snap.accounts.filter((x) => x.currency === currency && (!accountId || x.id === accountId));
    const histFrom = span.from < addMonths(span.to, -13) ? addMonths(span.to, -13) : span.from;
    const history = balanceHistory(accounts, snap.transactions, eachDay(histFrom, span.to), tz).map((p) => ({ label: fmt.dayKey(p.day), value: p.balanceMinor }));
    const startInstant = range.start ? new Date(range.start.getTime() - 1) : null;
    const endInstant = new Date(range.end.getTime() - 1);
    const accountTrends = accounts.map((x) => {
      const start = startInstant ? accountBalance(x, snap.transactions, startInstant) : x.openingBalanceMinor;
      const end = accountBalance(x, snap.transactions, endInstant);
      return { account: x, start, end, change: end - start };
    });
    return {
      summary,
      prev,
      avgDaily: averageDailySpending(summary, range, flows, tz),
      prevAvgDaily: prev && previous ? averageDailySpending(prev, previous, prevFlows, tz) : null,
      series,
      monthly,
      cats,
      prevCats,
      merchants: spendingByMerchant(flows, 10),
      income: incomeBySource(flows, snap.categories),
      largest: largestExpenses(flows, 10),
      split: recurringSplit(flows, snap.recurring),
      history,
      accountTrends,
      g,
    };
  }, [snap, currency, range, previous, accountId, categoryId, gran, tz, fmt]);

  const cmpSub = (cur: number, prev: number | null | undefined, invert = false) => {
    if (prev === null || prev === undefined || !previous) return 'No previous period';
    const c = compare(cur, prev);
    const good = invert ? c.changeMinor < 0 : c.changeMinor > 0;
    return (
      <span className={c.changeMinor === 0 ? '' : good ? 'text-ok' : 'text-bad'}>
        {fmt.money(c.changeMinor, currency, { sign: true })}
        {c.changePercent !== null ? ` (${c.changePercent > 0 ? '+' : ''}${c.changePercent}%)` : ''} vs {fmt.dayKey(previous.fromKey!)}–{fmt.dayKey(previous.toKey)}
      </span>
    );
  };

  const splitTotal = a.split.recurringMinor + a.split.otherMinor;

  return (
    <>
      <PageHeader title="Analytics" description={`${RANGE_LABELS[preset]} · transfers and balance adjustments are excluded from income and spending.`} />
      <Card className="mb-4" bodyClassName="grid gap-3 p-3 sm:grid-cols-4">
        <Field label="Currency" htmlFor="an-cur">
          <Select id="an-cur" value={currency} onChange={(e) => { setCurrency(e.target.value); setAccountId(''); }}>
            {(currencies.length ? currencies : [settings.currency]).map((c) => <option key={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Account" htmlFor="an-acc">
          <Select id="an-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">All {currency} accounts</option>
            {snap.accounts.filter((x) => x.currency === currency).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
        </Field>
        <Field label="Category" htmlFor="an-cat">
          <Select id="an-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All categories</option>
            <option value="__uncategorised__">Uncategorised</option>
            {snap.categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.kind})</option>)}
          </Select>
        </Field>
        <Field label="Group by" htmlFor="an-gran">
          <Select id="an-gran" value={gran} onChange={(e) => setGran(e.target.value as Granularity | 'auto')}>
            <option value="auto">Automatic</option>
            <option value="day">Day</option>
            <option value="week">Week</option>
            <option value="month">Month</option>
          </Select>
        </Field>
      </Card>

      {a.summary.count === 0 && a.accountTrends.length === 0 ? (
        <Card>
          <EmptyState icon={<ChartColumn className="size-8" />} title="Nothing to analyse yet">
            Analytics use only the transactions you record. Try a longer date range or record some income and expenses.
          </EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Income" value={money(a.summary.incomeMinor)} sub={cmpSub(a.summary.incomeMinor, a.prev?.incomeMinor)} />
            <Stat label="Spending (net of refunds)" value={money(a.summary.netSpendingMinor)} sub={cmpSub(a.summary.netSpendingMinor, a.prev?.netSpendingMinor, true)} />
            <Stat label="Net cash flow" value={fmt.money(a.summary.netCashFlowMinor, currency, { sign: true })} tone={a.summary.netCashFlowMinor < 0 ? 'bad' : 'ok'} sub={cmpSub(a.summary.netCashFlowMinor, a.prev?.netCashFlowMinor)} />
            <Stat label="Average daily spending" value={money(a.avgDaily)} sub={cmpSub(a.avgDaily, a.prevAvgDaily, true)} />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card title={`Income and spending by ${a.g}`} id="an-series">
              <IncomeExpenseBars data={a.series} money={money} compact={compact} label={`Income and spending per ${a.g}`} />
            </Card>
            <Card title="Monthly net cash flow" id="an-monthly">
              <CashFlowArea data={a.monthly} money={money} compact={compact} label="Net cash flow per month" />
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card title="Spending by category" id="an-cat" className="lg:col-span-2">
              {a.cats.length ? (
                <HBarList
                  money={money}
                  data={a.cats.map((c) => {
                    const prev = a.prevCats.get(c.key);
                    return { label: c.label, value: c.valueMinor, sub: prev !== undefined && previous ? `Previous period ${money(prev)}` : `${c.count} transaction${c.count === 1 ? '' : 's'}` };
                  })}
                />
              ) : (
                <EmptyState title="No spending in this period" />
              )}
            </Card>
            <Card title="Recurring vs one-off" id="an-split">
              {splitTotal ? (
                <>
                  <div className="flex h-3 overflow-hidden rounded-[2px]" role="img" aria-label={`Recurring ${Math.round((a.split.recurringMinor / splitTotal) * 100)} percent of gross spending`}>
                    <div className="bg-blue" style={{ width: `${(a.split.recurringMinor / splitTotal) * 100}%` }} />
                    <div className="flex-1 bg-surface-2" />
                  </div>
                  <dl className="mt-3 space-y-1.5 text-sm">
                    <div className="flex justify-between"><dt className="flex items-center gap-2"><span className="size-2.5 bg-blue" aria-hidden />Recurring</dt><dd className="tnum">{money(a.split.recurringMinor)}</dd></div>
                    <div className="flex justify-between"><dt className="flex items-center gap-2"><span className="size-2.5 bg-surface-2 ring-1 ring-rule" aria-hidden />One-off</dt><dd className="tnum">{money(a.split.otherMinor)}</dd></div>
                  </dl>
                  <p className="mt-2 text-xs text-muted">Gross expenses before refunds. “Recurring” means linked to, or matching, a recurring schedule.</p>
                </>
              ) : (
                <EmptyState title="No expenses in this period" />
              )}
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card title="Top merchants" id="an-merch">
              {a.merchants.length ? <HBarList money={money} data={a.merchants.map((m) => ({ label: m.label, value: m.valueMinor, sub: `${m.count}×` }))} /> : <EmptyState title="No merchant spending" />}
            </Card>
            <Card title="Income by source" id="an-income">
              {a.income.length ? <HBarList money={money} data={a.income.map((m) => ({ label: m.label, value: m.valueMinor, sub: `${m.count}×` }))} /> : <EmptyState title="No income in this period" />}
            </Card>
            <Card title="Largest expenses" id="an-largest" bodyClassName="p-2">
              {a.largest.length ? (
                <ul>
                  {a.largest.map((t) => <TxListItem key={t.id} tx={t} accounts={accountsById} categories={categoriesById} onClick={() => editor.open({ transaction: t })} />)}
                </ul>
              ) : (
                <EmptyState title="No expenses in this period" />
              )}
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card title="Balance trend" id="an-balance" className="lg:col-span-2">
              <BalanceLine data={a.history} money={money} compact={compact} label="Balance over the selected period" />
            </Card>
            <Card title="Account changes" id="an-accounts" bodyClassName="p-0">
              <table className="table">
                <thead><tr><th>Account</th><th className="text-right">Start</th><th className="text-right">End</th></tr></thead>
                <tbody>
                  {a.accountTrends.map((t) => (
                    <tr key={t.account.id}>
                      <td>
                        {t.account.name}
                        <span className={`block text-xs ${t.change < 0 ? 'text-bad' : 'text-ok'}`}>{fmt.money(t.change, currency, { sign: true })}</span>
                      </td>
                      <td className="num text-muted">{money(t.start)}</td>
                      <td className="num">{money(t.end)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        </>
      )}
      <AnalyticsTabsNote />
    </>
  );
}

function AnalyticsTabsNote() {
  return (
    <Card title="How these numbers are calculated" id="an-method" className="mt-6">
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
        <li>Income counts “Income” transactions. Spending is expenses minus refunds, attributed to the refunded category.</li>
        <li>Transfers between your accounts and balance adjustments never count as income or spending.</li>
        <li>Only accounts in the selected currency are included; currencies are never converted or combined.</li>
        <li>Days, weeks (Monday start) and months follow your time zone.</li>
      </ul>
    </Card>
  );
}
