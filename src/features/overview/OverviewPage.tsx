import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowRight, CalendarClock, Landmark, Plus, ShieldCheck } from 'lucide-react';
import { useAudit, useEditor, useRange } from '../../app/AppContexts';
import { useDerived, useLedger, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Badge, Button, Card, EmptyState, PageHeader, Progress } from '../../components/ui';
import { BalanceLine, Donut, IncomeExpenseBars } from '../../components/charts';
import { Swatch } from '../../components/Icon';
import { TxListItem } from '../transactions/TxBits';
import { accountBalance, balanceHistory, totalsByCurrency } from '../../domain/ledger';
import { autoGranularity, cashFlowSeries, compare, flowTransactions, rangeDays, spendingByCategory, summariseFlows } from '../../domain/analytics';
import { budgetProgress } from '../../domain/budgets';
import { upcomingOccurrences } from '../../domain/recurring';
import { RANGE_LABELS, addDays, addMonths, dayKey, eachDay, formatMonthKey, startOfDayKey } from '../../lib/dates';
import { ACCOUNT_TYPE_LABELS } from '../../domain/defaults';
import { MonthlyComparison } from '../analytics/MonthlyComparison';
import { useDrill } from '../analytics/useDrill';
import { OverviewCalendar } from './OverviewCalendar';
import { Hero } from './Hero';

export default function OverviewPage() {
  const snap = useLedger();
  const settings = useSettings();
  const { accountsById, categoriesById, balances } = useDerived();
  const { range, previous, preset } = useRange();
  const { outstanding } = useAudit();
  const editor = useEditor();
  const navigate = useNavigate();
  const drill = useDrill();
  const fmt = useFormat();
  const cur = settings.currency;
  const tz = settings.timeZone;
  const money = (v: number) => fmt.money(v, cur);
  const compact = (v: number) => fmt.money(v, cur, { compact: true });

  const data = useMemo(() => {
    const now = new Date();
    const today = dayKey(now, tz);
    const accounts = snap.accounts.filter((a) => a.currency === cur);
    const totals = totalsByCurrency(snap.accounts, balances);
    const total = totals.get(cur) ?? 0;
    const others = [...totals].filter(([c]) => c !== cur);
    const monthStart = `${today.slice(0, 7)}-01`;
    const endPrevMonth = new Date(startOfDayKey(monthStart, tz).getTime() - 1);
    const prevMonthTotal = accounts.reduce((s, a) => s + accountBalance(a, snap.transactions, endPrevMonth), 0);
    const flows = flowTransactions(snap.transactions, snap.accounts, { currency: cur, range });
    const summary = summariseFlows(flows);
    const prevSummary = previous ? summariseFlows(flowTransactions(snap.transactions, snap.accounts, { currency: cur, range: previous })) : null;
    const span = rangeDays(range, flows, tz);
    // Balance history: at least 30 days for very short ranges, at most ~13 months of daily points.
    const histFrom = span.from > addDays(span.to, -29) ? addDays(span.to, -29) : span.from < addMonths(span.to, -13) ? addMonths(span.to, -13) : span.from;
    const history = balanceHistory(accounts, snap.transactions, eachDay(histFrom, span.to), tz).map((p) => ({ label: fmt.dayKey(p.day), value: p.balanceMinor }));
    const gran = autoGranularity(span.from, span.to);
    const bars = cashFlowSeries(flows, range, gran, tz).map((p) => ({
      label: gran === 'month' ? formatMonthKey(p.key) : fmt.dayKey(p.key).replace(/ \d{4}$/, ''),
      income: p.incomeMinor,
      spending: p.spendingMinor,
    }));
    const categories = spendingByCategory(flows, snap.transactions, snap.categories).map((b) => ({ key: b.key, label: b.label, value: b.valueMinor }));
    const monthlyBudgets = snap.budgets.filter((b) => !b.archived && b.currency === cur && b.period === 'monthly');
    const overall = monthlyBudgets.filter((b) => !b.categoryId);
    const budgetRows = (overall.length ? overall : monthlyBudgets).map((b) => budgetProgress(b, snap.transactions, snap.accounts, now, tz));
    const upcoming = upcomingOccurrences(snap.recurring, snap.transactions, today, tz, 14, 30).slice(0, 6);
    return { total, others, prevMonthTotal, summary, prevSummary, history, bars, categories, budgetRows, upcoming, gran };
  }, [snap, balances, cur, tz, range, previous, fmt]);

  if (!snap.accounts.length) {
    return (
      <>
        <PageHeader title="Overview" />
        <Card>
          <EmptyState icon={<Landmark className="size-8" />} title="Add your first account" action={<Button variant="primary" onClick={() => navigate('/accounts?new=1')}>Create an account</Button>}>
            Start with a bank account and a separate cash wallet. Balances are calculated from what you record.
          </EmptyState>
        </Card>
      </>
    );
  }

  const balanceChange = compare(data.total, data.prevMonthTotal);
  const rangeLabel = RANGE_LABELS[preset];
  const delta = (cmp: ReturnType<typeof compare> | null, invert = false) => {
    if (!cmp || cmp.previousMinor === 0) return <span>No earlier data to compare</span>;
    const up = cmp.changeMinor > 0;
    const good = invert ? !up : up;
    return (
      <span className={cmp.changeMinor === 0 ? '' : good ? 'text-ok' : 'text-bad'}>
        {fmt.money(cmp.changeMinor, cur, { sign: true })} vs previous period
        {cmp.changePercent !== null && ` (${cmp.changePercent > 0 ? '+' : ''}${cmp.changePercent}%)`}
      </span>
    );
  };
  const budgetTotal = data.budgetRows.reduce((s, b) => s + b.budget.amountMinor, 0);
  const budgetSpent = data.budgetRows.reduce((s, b) => s + b.spentMinor, 0);
  const budgetPct = budgetTotal ? (budgetSpent / budgetTotal) * 100 : 0;

  return (
    <>
      <PageHeader title="Overview" description={`${rangeLabel} · amounts in ${cur}`} />
      <Hero
        balance={money(data.total)}
        balanceSub={`${fmt.money(balanceChange.changeMinor, cur, { sign: true })} since last month end`}
        onAdd={() => editor.open()}
        rangeLabel={rangeLabel}
        income={money(data.summary.incomeMinor)}
        incomeSub={delta(data.prevSummary && compare(data.summary.incomeMinor, data.prevSummary.incomeMinor))}
        spending={money(data.summary.netSpendingMinor)}
        spendingSub={
          <>
            {data.summary.refundMinor > 0 && <span className="block">After {money(data.summary.refundMinor)} refunds</span>}
            {delta(data.prevSummary && compare(data.summary.netSpendingMinor, data.prevSummary.netSpendingMinor), true)}
          </>
        }
        net={fmt.money(data.summary.netCashFlowMinor, cur, { sign: true })}
        netTone={data.summary.netCashFlowMinor < 0 ? 'bad' : data.summary.netCashFlowMinor > 0 ? 'ok' : undefined}
      />
      {data.others.length > 0 && (
        <p className="mt-2 text-xs text-muted">
          Also held, not converted: {data.others.map(([c, v]) => fmt.money(v, c)).join(' · ')}
        </p>
      )}

      <div className="mt-4 grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <OverviewCalendar />
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-1">
        <Card title="Accounts" id="ov-accounts" actions={<Link className="text-xs text-blue hover:underline" to="/accounts">Manage</Link>} bodyClassName="p-2">
          <ul>
            {snap.accounts
              .filter((a) => !a.archived)
              .sort((a, b) => (balances.get(b.id) ?? 0) - (balances.get(a.id) ?? 0))
              .map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-2 py-2">
                  <Swatch icon={a.icon} color={a.color} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{a.name}</span>
                    <span className="block text-xs text-muted">{ACCOUNT_TYPE_LABELS[a.type]}</span>
                  </span>
                  <span className={`tnum text-sm font-medium ${(balances.get(a.id) ?? 0) < 0 ? 'text-bad' : ''}`}>{fmt.money(balances.get(a.id) ?? 0, a.currency)}</span>
                </li>
              ))}
          </ul>
        </Card>
          <Card title="Budgets this month" id="ov-budget" actions={<Link className="text-xs text-blue hover:underline" to="/budgets">Details</Link>}>
            {data.budgetRows.length ? (
              <>
                <div className="flex items-baseline justify-between text-sm">
                  <span className="tnum font-medium">{money(budgetSpent)}</span>
                  <span className="text-muted">of {money(budgetTotal)}</span>
                </div>
                <div className="mt-2">
                  <Progress value={budgetPct} tone={budgetPct > 100 ? 'bad' : data.budgetRows.some((b) => b.state !== 'ok') ? 'warn' : 'blue'} label="Budget used" />
                </div>
                <p className="mt-1.5 text-xs text-muted">{Math.round(budgetPct)}% used</p>
              </>
            ) : (
              <p className="text-sm text-muted">No monthly budgets yet. Budgets are optional.</p>
            )}
          </Card>
          <Card title="Upcoming recurring" id="ov-upcoming" actions={<Link className="text-xs text-blue hover:underline" to="/recurring">All</Link>}>
            {data.upcoming.length ? (
              <ul className="space-y-2">
                {data.upcoming.map((o) => (
                  <li key={`${o.recurring.id}-${o.date}`} className="flex items-center gap-2 text-sm">
                    <CalendarClock className={`size-4 shrink-0 ${o.state === 'overdue' ? 'text-bad' : 'text-muted'}`} aria-hidden />
                    <span className="min-w-0 flex-1 truncate">{o.recurring.name}</span>
                    <span className={`text-xs ${o.state === 'overdue' ? 'text-bad' : 'text-muted'}`}>{o.state === 'overdue' ? 'Overdue' : o.state === 'due' ? 'Today' : fmt.dayKey(o.date)}</span>
                    <span className="tnum">{fmt.money(o.recurring.amountMinor, accountsById.get(o.recurring.accountId)?.currency)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nothing due in the next two weeks.</p>
            )}
          </Card>
        </div>
      </div>

      <MonthlyComparison currency={cur} className="mt-4" />

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title={`Spending by category · ${rangeLabel}`} id="ov-cats">
          {data.categories.some((c) => c.value > 0) ? <Donut data={data.categories} money={money} label="Share of spending by category" onSelect={(key) => drill.category(key, undefined, cur)} /> : <EmptyState title="No spending in this period" />}
        </Card>
        <Card title={`Income vs spending · ${rangeLabel}`} id="ov-bars">
          {data.summary.count ? <IncomeExpenseBars data={data.bars} money={money} compact={compact} label="Income and spending by period" /> : <EmptyState title="No income or spending in this period" />}
        </Card>
      </div>

      <Card title="Balance history" id="ov-balance" className="mt-4">
        <BalanceLine data={data.history} money={money} compact={compact} label={`Combined ${cur} balance over time`} />
      </Card>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Recent transactions" id="ov-recent" className="lg:col-span-2" actions={<Link className="text-xs text-blue hover:underline" to="/transactions">View all</Link>} bodyClassName="p-2">
          {snap.transactions.length ? (
            <ul>
              {snap.transactions.slice(0, 8).map((t) => (
                <TxListItem key={t.id} tx={t} accounts={accountsById} categories={categoriesById} onClick={() => editor.open({ transaction: t })} />
              ))}
            </ul>
          ) : (
            <EmptyState title="Nothing recorded yet" action={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => editor.open()}>Add a transaction</Button>}>
              Record income and expenses as they happen. Press N any time.
            </EmptyState>
          )}
        </Card>
        <div className="min-w-0">
          <Card title="Audit" id="ov-audit" actions={<Link className="text-xs text-blue hover:underline" to="/audit">Open</Link>}>
            {outstanding.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-ok">
                <ShieldCheck className="size-4" aria-hidden /> No outstanding findings.
              </p>
            ) : (
              <>
                <p className="text-sm">
                  <span className="tnum text-2xl font-semibold">{outstanding.length}</span> finding{outstanding.length === 1 ? '' : 's'} to review
                </p>
                <ul className="mt-2 space-y-1.5">
                  {outstanding.slice(0, 3).map((f) => (
                    <li key={f.id} className="flex items-start gap-2 text-sm">
                      <Badge tone={f.severity === 'critical' ? 'bad' : f.severity === 'warning' ? 'warn' : 'blue'}>{f.severity}</Badge>
                      <span className="min-w-0 flex-1 truncate">{f.title}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      </div>

      <Link to="/analytics" className="mt-4 inline-flex items-center gap-1 text-sm text-blue hover:underline">
        Explore analytics <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </>
  );
}
