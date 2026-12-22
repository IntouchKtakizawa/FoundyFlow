/**
 * Budget calculations. Spending is net of refunds, transfers and adjustments
 * are excluded, and only accounts in the budget's currency count.
 */
import type { Account, Budget, Transaction } from '../types/schemas';
import { type DateRange, addDays, addMonths, dayKey, diffDays, parseDayKey, resolveRange, startOfDayKey } from '../lib/dates';
import { flowTransactions } from './analytics';
import { refundCategory } from './analytics';

export interface BudgetPeriod {
  fromKey: string;
  toKey: string;
  range: DateRange;
}

/** The budget period that contains `now` (monthly) or the budget's fixed custom span. */
export function budgetPeriod(budget: Budget, now: Date, timeZone: string, monthOffset = 0): BudgetPeriod {
  if (budget.period === 'custom' && budget.startDate && budget.endDate) {
    const range = resolveRange('custom', now, timeZone, { from: budget.startDate, to: budget.endDate });
    return { fromKey: budget.startDate, toKey: budget.endDate, range };
  }
  const today = dayKey(now, timeZone);
  const { year, month } = parseDayKey(today);
  const fromKey = addMonths(`${year}-${String(month).padStart(2, '0')}-01`, monthOffset, 1);
  const toKey = addDays(addMonths(fromKey, 1, 1), -1);
  return {
    fromKey,
    toKey,
    range: { start: startOfDayKey(fromKey, timeZone), end: startOfDayKey(addDays(toKey, 1), timeZone), fromKey, toKey },
  };
}

export type BudgetState = 'ok' | 'warning' | 'over';

export interface BudgetProgress {
  budget: Budget;
  period: BudgetPeriod;
  spentMinor: number;
  remainingMinor: number;
  /** Percentage used (can exceed 100). */
  percent: number;
  state: BudgetState;
}

export function budgetSpent(budget: Budget, txs: readonly Transaction[], accounts: readonly Account[], range: DateRange): number {
  const flows = flowTransactions(txs, accounts, { currency: budget.currency, range });
  const txById = new Map(txs.map((t) => [t.id, t]));
  let spent = 0;
  for (const tx of flows) {
    if (tx.type !== 'expense' && tx.type !== 'refund') continue;
    const cat = tx.type === 'refund' ? refundCategory(tx, txById) : tx.categoryId;
    if (budget.categoryId && cat !== budget.categoryId) continue;
    spent += tx.type === 'expense' ? tx.amountMinor : -tx.amountMinor;
  }
  return spent;
}

export function budgetProgress(
  budget: Budget,
  txs: readonly Transaction[],
  accounts: readonly Account[],
  now: Date,
  timeZone: string,
  monthOffset = 0,
): BudgetProgress {
  const period = budgetPeriod(budget, now, timeZone, monthOffset);
  const spentMinor = budgetSpent(budget, txs, accounts, period.range);
  const percent = Math.round((spentMinor / budget.amountMinor) * 1000) / 10;
  const state: BudgetState = spentMinor > budget.amountMinor ? 'over' : percent >= budget.warnAtPercent ? 'warning' : 'ok';
  return { budget, period, spentMinor, remainingMinor: budget.amountMinor - spentMinor, percent, state };
}

/** Previous monthly periods' results, oldest first (current month excluded). */
export function budgetHistory(
  budget: Budget,
  txs: readonly Transaction[],
  accounts: readonly Account[],
  now: Date,
  timeZone: string,
  months = 6,
): BudgetProgress[] {
  if (budget.period !== 'monthly') return [];
  const out: BudgetProgress[] = [];
  for (let i = months; i >= 1; i--) out.push(budgetProgress(budget, txs, accounts, now, timeZone, -i));
  return out;
}

export interface BudgetPace {
  phase: 'upcoming' | 'active' | 'ended';
  /** Share of the period that has passed, today included (0–100). */
  elapsedPercent: number;
  /** What an even spend would have used by the end of today. */
  expectedMinor: number;
  /** Days left, today included. */
  daysLeft: number;
  /** Even daily amount that keeps the rest of the period within plan. */
  dailyMinor: number;
}

/** How spending compares with the time that has passed in the period. */
export function budgetPace(p: BudgetProgress, todayKey: string): BudgetPace {
  const total = diffDays(p.period.fromKey, p.period.toKey) + 1;
  const elapsed = Math.min(total, Math.max(0, diffDays(p.period.fromKey, todayKey) + 1));
  const phase = todayKey < p.period.fromKey ? 'upcoming' : todayKey > p.period.toKey ? 'ended' : 'active';
  const daysLeft = phase === 'ended' ? 0 : phase === 'upcoming' ? total : total - elapsed + 1;
  return {
    phase,
    elapsedPercent: (elapsed / total) * 100,
    expectedMinor: Math.round((p.budget.amountMinor * elapsed) / total),
    daysLeft,
    dailyMinor: daysLeft ? Math.floor(Math.max(0, p.remainingMinor) / daysLeft) : 0,
  };
}
