import { describe, expect, it } from 'vitest';
import { goalProgress, goalTotals, monthsUntil } from '../../src/domain/goals';
import { budgetPace, budgetProgress } from '../../src/domain/budgets';
import { readableInk } from '../../src/features/accounts/readableInk';
import type { Budget, Goal } from '../../src/types/schemas';

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: 'goal_1', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', rev: 1,
  name: 'Trip', currency: 'THB', targetMinor: 100_000, savedMinor: 25_000, archived: false, ...over,
});

describe('monthsUntil', () => {
  it.each([
    ['2026-03-10', '2026-03-10', 1],
    ['2026-03-10', '2026-03-31', 1],
    ['2026-03-10', '2026-04-10', 1],
    ['2026-03-10', '2026-04-11', 2],
    ['2026-01-31', '2026-02-28', 1],
    ['2026-03-10', '2027-03-10', 12],
    ['2026-03-10', '2026-01-01', 1],
  ])('%s to %s is %i', (a, b, n) => expect(monthsUntil(a, b)).toBe(n));
});

describe('goalProgress', () => {
  it('asks for the remainder spread over the months left, rounded up', () => {
    const p = goalProgress(goal({ targetDate: '2026-06-10' }), '2026-03-10');
    expect(p).toMatchObject({ status: 'dated', remainingMinor: 75_000, monthsLeft: 3, monthlyMinor: 25_000, percent: 25 });
    expect(goalProgress(goal({ savedMinor: 0, targetDate: '2026-06-10' }), '2026-03-10').monthlyMinor).toBe(33_334);
  });
  it('has no monthly amount without a date or after it passed', () => {
    expect(goalProgress(goal(), '2026-03-10')).toMatchObject({ status: 'open', monthlyMinor: null });
    expect(goalProgress(goal({ targetDate: '2026-03-09' }), '2026-03-10')).toMatchObject({ status: 'overdue', monthlyMinor: null });
  });
  it('wants the whole remainder when the target is today', () => {
    expect(goalProgress(goal({ targetDate: '2026-03-10' }), '2026-03-10').monthlyMinor).toBe(75_000);
  });
  it('never shows 100% early, and marks reached and over-saved goals', () => {
    expect(goalProgress(goal({ savedMinor: 99_999 }), '2026-03-10').percent).toBe(99);
    expect(goalProgress(goal({ savedMinor: 120_000, targetDate: '2026-01-01' }), '2026-03-10')).toMatchObject({ status: 'reached', remainingMinor: 0, percent: 120 });
  });
});

describe('goalTotals', () => {
  it('keeps currencies apart and ignores archived goals', () => {
    const totals = goalTotals([goal(), goal({ currency: 'USD', targetMinor: 500, savedMinor: 100 }), goal(), goal({ archived: true })]);
    expect([...totals]).toEqual([
      ['THB', { savedMinor: 50_000, targetMinor: 200_000 }],
      ['USD', { savedMinor: 100, targetMinor: 500 }],
    ]);
  });
});

describe('budgetPace', () => {
  const budget: Budget = {
    id: 'bud_1', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', rev: 1,
    name: 'All', currency: 'THB', amountMinor: 30_000, period: 'custom', startDate: '2026-04-01', endDate: '2026-04-30', warnAtPercent: 80, archived: false,
  };
  const at = (day: string) => budgetPace(budgetProgress(budget, [], [], new Date(`${day}T05:00:00Z`), 'Asia/Bangkok'), day);
  it('spreads the plan evenly, counting today', () => {
    expect(at('2026-04-10')).toMatchObject({ phase: 'active', expectedMinor: 10_000, daysLeft: 21, dailyMinor: 1428 });
  });
  it('handles periods that have not started or are over', () => {
    expect(at('2026-03-30')).toMatchObject({ phase: 'upcoming', expectedMinor: 0, daysLeft: 30 });
    expect(at('2026-05-02')).toMatchObject({ phase: 'ended', expectedMinor: 30_000, daysLeft: 0, dailyMinor: 0 });
  });
});

describe('readableInk', () => {
  it('picks the higher-contrast text colour', () => {
    expect(readableInk('#4e2a84')).toBe('#ffffff');
    expect(readableInk('#1ba5e0')).toBe('#000000');
    expect(readableInk('nonsense')).toBe('#ffffff');
  });
});
