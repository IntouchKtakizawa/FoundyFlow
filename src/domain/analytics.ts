/**
 * Income and spending analytics.
 *
 * Rules (see docs/FINANCIAL_CALCULATIONS.md):
 *  - Transfers move money between your own accounts: never income or spending.
 *  - Balance adjustments correct the ledger: never income or spending.
 *  - Refunds reduce spending in the refunded category (net spending).
 *  - Only accounts in the selected currency are included; currencies are never mixed.
 */
import type { Account, Category, Recurring, Transaction } from '../types/schemas';
import { type DateRange, addDays, addMonths, dayKey, diffDays, eachDay, eachMonth, inRange, monthKey, resolveRange, weekStartKey } from '../lib/dates';
import { roundMinor } from '../lib/money';

export interface AnalyticsFilter {
  currency: string;
  range: DateRange;
  accountIds?: readonly string[] | null;
  categoryIds?: readonly string[] | null;
}

export const UNCATEGORISED = '__uncategorised__';

export function normaliseMerchant(m: string | undefined): string {
  return (m ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Resolve the spending category of a refund (its own, else the refunded expense's). */
export function refundCategory(tx: Transaction, byId: Map<string, Transaction>): string | undefined {
  if (tx.categoryId) return tx.categoryId;
  return tx.refundOf ? byId.get(tx.refundOf)?.categoryId : undefined;
}

/** Transactions relevant to flow analytics (income/expense/refund) after filters. */
export function flowTransactions(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  filter: AnalyticsFilter,
): Transaction[] {
  const acctById = new Map(accounts.map((a) => [a.id, a]));
  const acctSet = filter.accountIds?.length ? new Set(filter.accountIds) : null;
  const catSet = filter.categoryIds?.length ? new Set(filter.categoryIds) : null;
  const txById = new Map(txs.map((t) => [t.id, t]));
  return txs.filter((tx) => {
    if (tx.type !== 'income' && tx.type !== 'expense' && tx.type !== 'refund') return false;
    const acct = acctById.get(tx.accountId);
    if (!acct || acct.currency !== filter.currency) return false;
    if (Date.parse(tx.occurredAt) < Date.parse(acct.openingDate)) return false;
    if (acctSet && !acctSet.has(tx.accountId)) return false;
    if (!inRange(tx.occurredAt, filter.range)) return false;
    if (catSet) {
      const cat = tx.type === 'refund' ? refundCategory(tx, txById) : tx.categoryId;
      if (!catSet.has(cat ?? UNCATEGORISED)) return false;
    }
    return true;
  });
}

export interface FlowSummary {
  incomeMinor: number;
  expenseMinor: number;
  refundMinor: number;
  /** expenses − refunds */
  netSpendingMinor: number;
  /** income − net spending */
  netCashFlowMinor: number;
  count: number;
}

export function summariseFlows(flowTxs: readonly Transaction[]): FlowSummary {
  let income = 0;
  let expense = 0;
  let refund = 0;
  for (const tx of flowTxs) {
    if (tx.type === 'income') income += tx.amountMinor;
    else if (tx.type === 'expense') expense += tx.amountMinor;
    else if (tx.type === 'refund') refund += tx.amountMinor;
  }
  const net = expense - refund;
  return {
    incomeMinor: income,
    expenseMinor: expense,
    refundMinor: refund,
    netSpendingMinor: net,
    netCashFlowMinor: income - net,
    count: flowTxs.length,
  };
}

export function flowSummary(txs: readonly Transaction[], accounts: readonly Account[], filter: AnalyticsFilter): FlowSummary {
  return summariseFlows(flowTransactions(txs, accounts, filter));
}

export interface Bucket {
  key: string;
  label: string;
  valueMinor: number;
  count: number;
}

/** Net spending per category (refunds subtract from their category). Sorted descending. */
export function spendingByCategory(
  flowTxs: readonly Transaction[],
  allTxs: readonly Transaction[],
  categories: readonly Category[],
): Bucket[] {
  const txById = new Map(allTxs.map((t) => [t.id, t]));
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const map = new Map<string, Bucket>();
  for (const tx of flowTxs) {
    if (tx.type !== 'expense' && tx.type !== 'refund') continue;
    const cat = (tx.type === 'refund' ? refundCategory(tx, txById) : tx.categoryId) ?? UNCATEGORISED;
    const b = map.get(cat) ?? { key: cat, label: names.get(cat) ?? 'Uncategorised', valueMinor: 0, count: 0 };
    b.valueMinor += tx.type === 'expense' ? tx.amountMinor : -tx.amountMinor;
    b.count += 1;
    map.set(cat, b);
  }
  return [...map.values()].filter((b) => b.valueMinor !== 0).sort((a, b) => b.valueMinor - a.valueMinor);
}

export function spendingByMerchant(flowTxs: readonly Transaction[], limit = 10): Bucket[] {
  const map = new Map<string, Bucket>();
  for (const tx of flowTxs) {
    if (tx.type !== 'expense' && tx.type !== 'refund') continue;
    const key = normaliseMerchant(tx.merchant) || '__none__';
    const b = map.get(key) ?? { key, label: tx.merchant?.trim() || 'No merchant', valueMinor: 0, count: 0 };
    b.valueMinor += tx.type === 'expense' ? tx.amountMinor : -tx.amountMinor;
    b.count += 1;
    map.set(key, b);
  }
  return [...map.values()]
    .filter((b) => b.valueMinor > 0)
    .sort((a, b) => b.valueMinor - a.valueMinor)
    .slice(0, limit);
}

/** Income grouped by category, falling back to the source/merchant label. */
export function incomeBySource(flowTxs: readonly Transaction[], categories: readonly Category[]): Bucket[] {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const map = new Map<string, Bucket>();
  for (const tx of flowTxs) {
    if (tx.type !== 'income') continue;
    const key = tx.categoryId ?? `src:${normaliseMerchant(tx.merchant) || 'unspecified'}`;
    const label = tx.categoryId ? (names.get(tx.categoryId) ?? 'Unknown category') : tx.merchant?.trim() || 'Uncategorised income';
    const b = map.get(key) ?? { key, label, valueMinor: 0, count: 0 };
    b.valueMinor += tx.amountMinor;
    b.count += 1;
    map.set(key, b);
  }
  return [...map.values()].sort((a, b) => b.valueMinor - a.valueMinor);
}

export type Granularity = 'day' | 'week' | 'month';

export interface SeriesPoint {
  key: string;
  incomeMinor: number;
  spendingMinor: number;
  netMinor: number;
}

/** Bounded inclusive day span covered by a range (all-time starts at the first transaction). */
export function rangeDays(range: DateRange, flowTxs: readonly Transaction[], timeZone: string): { from: string; to: string } {
  let from = range.fromKey;
  if (!from) {
    let min: string | null = null;
    for (const tx of flowTxs) {
      const k = dayKey(tx.occurredAt, timeZone);
      if (!min || k < min) min = k;
    }
    from = min ?? range.toKey;
  }
  return { from, to: range.toKey };
}

export function cashFlowSeries(
  flowTxs: readonly Transaction[],
  range: DateRange,
  granularity: Granularity,
  timeZone: string,
): SeriesPoint[] {
  const { from, to } = rangeDays(range, flowTxs, timeZone);
  const keyOf = (instant: string) => {
    const d = dayKey(instant, timeZone);
    return granularity === 'day' ? d : granularity === 'week' ? weekStartKey(d) : monthKey(instant, timeZone);
  };
  let keys: string[];
  if (granularity === 'month') keys = eachMonth(from, to);
  else if (granularity === 'week') {
    keys = [];
    for (let k = weekStartKey(from); k <= to; k = addDays(k, 7)) keys.push(k);
  } else keys = eachDay(from, to);
  const map = new Map<string, SeriesPoint>(keys.map((k) => [k, { key: k, incomeMinor: 0, spendingMinor: 0, netMinor: 0 }]));
  for (const tx of flowTxs) {
    const p = map.get(keyOf(tx.occurredAt));
    if (!p) continue;
    if (tx.type === 'income') p.incomeMinor += tx.amountMinor;
    else if (tx.type === 'expense') p.spendingMinor += tx.amountMinor;
    else if (tx.type === 'refund') p.spendingMinor -= tx.amountMinor;
  }
  for (const p of map.values()) p.netMinor = p.incomeMinor - p.spendingMinor;
  return [...map.values()];
}

/** Pick a sensible bucket size for a span. */
export function autoGranularity(fromKey: string, toKey: string): Granularity {
  const days = diffDays(fromKey, toKey) + 1;
  if (days <= 45) return 'day';
  if (days <= 200) return 'week';
  return 'month';
}

/** Average daily net spending across the range (days elapsed, inclusive). */
export function averageDailySpending(summary: FlowSummary, range: DateRange, flowTxs: readonly Transaction[], timeZone: string): number {
  const { from, to } = rangeDays(range, flowTxs, timeZone);
  const days = Math.max(1, diffDays(from, to) + 1);
  return roundMinor(summary.netSpendingMinor / days);
}

export function largestExpenses(flowTxs: readonly Transaction[], limit = 10): Transaction[] {
  return flowTxs
    .filter((t) => t.type === 'expense')
    .sort((a, b) => b.amountMinor - a.amountMinor || (a.occurredAt < b.occurredAt ? 1 : -1))
    .slice(0, limit);
}

/** Whether an expense belongs to a recurring schedule (linked, or same merchant/category and account). */
export function isRecurringExpense(tx: Transaction, recurring: readonly Recurring[]): boolean {
  if (tx.recurringId) return true;
  const m = normaliseMerchant(tx.merchant);
  return recurring.some(
    (r) =>
      r.kind === 'expense' &&
      r.accountId === tx.accountId &&
      ((m && normaliseMerchant(r.merchant) === m) || (!m && !!r.categoryId && r.categoryId === tx.categoryId && r.amountMinor === tx.amountMinor)),
  );
}

export function recurringSplit(flowTxs: readonly Transaction[], recurring: readonly Recurring[]): { recurringMinor: number; otherMinor: number } {
  let rec = 0;
  let other = 0;
  for (const tx of flowTxs) {
    if (tx.type !== 'expense') continue;
    if (isRecurringExpense(tx, recurring)) rec += tx.amountMinor;
    else other += tx.amountMinor;
  }
  return { recurringMinor: rec, otherMinor: other };
}

export interface Comparison {
  currentMinor: number;
  previousMinor: number;
  changeMinor: number;
  /** Percentage change, null when the previous value is 0. */
  changePercent: number | null;
}

export function compare(current: number, previous: number): Comparison {
  return {
    currentMinor: current,
    previousMinor: previous,
    changeMinor: current - previous,
    changePercent: previous === 0 ? null : Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10,
  };
}

export interface MonthRow {
  /** YYYY-MM */
  key: string;
  /** First and last day counted. The current month stops at today. */
  from: string;
  to: string;
  /** True while the month is still running. */
  partial: boolean;
  incomeMinor: number;
  spendingMinor: number;
  netMinor: number;
  /** Month over month. A running month is compared with the same days of the month before. */
  income: Comparison;
  spending: Comparison;
  net: Comparison;
}

/** Income and net spending for the last `months` calendar months, oldest first. */
export function monthlyComparison(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  opts: { currency: string; months: number; today: string; timeZone: string; accountIds?: readonly string[] | null; categoryIds?: readonly string[] | null },
): MonthRow[] {
  const { today, timeZone, months } = opts;
  const thisMonth = `${today.slice(0, 7)}-01`;
  const between = (from: string, to: string) => resolveRange('custom', new Date(), timeZone, { from, to });
  // One extra month in front so the first row has something to compare with.
  const range = between(addMonths(thisMonth, -months, 1), today);
  const filter = { currency: opts.currency, accountIds: opts.accountIds, categoryIds: opts.categoryIds };
  const series = cashFlowSeries(flowTransactions(txs, accounts, { ...filter, range }), range, 'month', timeZone);
  const running = addDays(today, 1).slice(0, 7) === today.slice(0, 7);
  return series.slice(1).map((p, i) => {
    const from = `${p.key}-01`;
    const last = addDays(addMonths(from, 1, 1), -1);
    const partial = running && p.key === today.slice(0, 7);
    let before: { incomeMinor: number; spendingMinor: number; netMinor: number } = series[i]!;
    if (partial) {
      const toDate = flowSummary(txs, accounts, { ...filter, range: between(addMonths(from, -1, 1), addMonths(today, -1)) });
      before = { incomeMinor: toDate.incomeMinor, spendingMinor: toDate.netSpendingMinor, netMinor: toDate.netCashFlowMinor };
    }
    return {
      key: p.key,
      from,
      to: p.key === today.slice(0, 7) ? today : last,
      partial,
      incomeMinor: p.incomeMinor,
      spendingMinor: p.spendingMinor,
      netMinor: p.netMinor,
      income: compare(p.incomeMinor, before.incomeMinor),
      spending: compare(p.spendingMinor, before.spendingMinor),
      net: compare(p.netMinor, before.netMinor),
    };
  });
}
