/**
 * Savings-goal maths. Goals only track money set aside: they never create
 * transactions or change balances. All amounts are integer minor units and
 * totals are kept per currency.
 */
import type { Goal } from '../types/schemas';
import { parseDayKey } from '../lib/dates';

/**
 * Monthly contributions left between two day keys. A partial month counts as
 * one, and the result is never below 1 (so "due today" still asks for the
 * whole remainder).
 */
export function monthsUntil(todayKey: string, targetKey: string): number {
  const a = parseDayKey(todayKey);
  const b = parseDayKey(targetKey);
  return Math.max(1, (b.year - a.year) * 12 + (b.month - a.month) + (b.day > a.day ? 1 : 0));
}

export type GoalStatus = 'reached' | 'overdue' | 'dated' | 'open';

export interface GoalProgress {
  status: GoalStatus;
  remainingMinor: number;
  /** Whole percent, rounded down so 100 means the target was really reached. */
  percent: number;
  /** Amount to set aside each month to make the target date (dated goals only). */
  monthlyMinor: number | null;
  monthsLeft: number | null;
}

export function goalProgress(goal: Pick<Goal, 'savedMinor' | 'targetMinor' | 'targetDate'>, todayKey: string): GoalProgress {
  const remainingMinor = Math.max(0, goal.targetMinor - goal.savedMinor);
  const percent = Math.floor((goal.savedMinor * 100) / goal.targetMinor);
  const none = { remainingMinor, percent, monthlyMinor: null, monthsLeft: null };
  if (remainingMinor === 0) return { ...none, status: 'reached' };
  if (!goal.targetDate) return { ...none, status: 'open' };
  if (goal.targetDate < todayKey) return { ...none, status: 'overdue' };
  const monthsLeft = monthsUntil(todayKey, goal.targetDate);
  return { ...none, status: 'dated', monthsLeft, monthlyMinor: Math.ceil(remainingMinor / monthsLeft) };
}

/** Saved and target totals per currency, ignoring archived goals. */
export function goalTotals(goals: readonly Goal[]): Map<string, { savedMinor: number; targetMinor: number }> {
  const out = new Map<string, { savedMinor: number; targetMinor: number }>();
  for (const g of goals) {
    if (g.archived) continue;
    const t = out.get(g.currency) ?? { savedMinor: 0, targetMinor: 0 };
    out.set(g.currency, { savedMinor: t.savedMinor + g.savedMinor, targetMinor: t.targetMinor + g.targetMinor });
  }
  return out;
}
