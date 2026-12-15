import { describe, expect, it } from 'vitest';
import { accountBalance, balanceHistory, balancesByAccount, totalsByCurrency } from '../../src/domain/ledger';
import { flowSummary, spendingByCategory, flowTransactions, cashFlowSeries, averageDailySpending, compare } from '../../src/domain/analytics';
import { computeBreakdown, reconcile } from '../../src/domain/reconciliation';
import { resolveRange } from '../../src/lib/dates';
import { account, category, tx } from './fixtures';

const TZ = 'Asia/Bangkok';
const ALL = resolveRange('all', new Date('2026-12-31T00:00:00Z'), TZ);

describe('account balances', () => {
  const scb = account({ name: 'SCB', openingBalanceMinor: 1_000_00 });
  const cash = account({ name: 'Cash', type: 'cash', openingBalanceMinor: 200_00 });

  it('returns the opening balance for an empty ledger', () => {
    expect(accountBalance(scb, [])).toBe(1_000_00);
  });

  it('applies income, expenses, refunds and adjustments', () => {
    const txs = [
      tx({ type: 'income', amountMinor: 500_00, accountId: scb.id }),
      tx({ type: 'expense', amountMinor: 120_50, accountId: scb.id }),
      tx({ type: 'refund', amountMinor: 20_50, accountId: scb.id }),
      tx({ type: 'adjustment', amountMinor: -3_00, accountId: scb.id }),
    ];
    expect(accountBalance(scb, txs)).toBe(1_000_00 + 500_00 - 120_50 + 20_50 - 3_00);
  });

  it('moves transfers between accounts without changing the total', () => {
    const txs = [tx({ type: 'transfer', amountMinor: 300_00, accountId: scb.id, toAccountId: cash.id })];
    const b = balancesByAccount([scb, cash], txs);
    expect(b.get(scb.id)).toBe(700_00);
    expect(b.get(cash.id)).toBe(500_00);
    expect(totalsByCurrency([scb, cash], b).get('THB')).toBe(1_200_00);
  });

  it('uses the converted amount for cross-currency transfers and never mixes currencies', () => {
    const usd = account({ name: 'USD wallet', currency: 'USD', openingBalanceMinor: 0 });
    const txs = [tx({ type: 'transfer', amountMinor: 3_400_00, accountId: scb.id, toAccountId: usd.id, toAmountMinor: 100_00 })];
    const b = balancesByAccount([scb, usd], txs);
    expect(b.get(usd.id)).toBe(100_00);
    const totals = totalsByCurrency([scb, usd], b);
    expect(totals.get('THB')).toBe(1_000_00 - 3_400_00);
    expect(totals.get('USD')).toBe(100_00);
  });

  it('allows negative balances and excludes transactions before the opening date', () => {
    const late = account({ openingBalanceMinor: 0, openingDate: '2026-03-01T00:00:00.000Z' });
    const txs = [
      tx({ type: 'expense', amountMinor: 50_00, accountId: late.id, occurredAt: '2026-02-20T00:00:00.000Z' }),
      tx({ type: 'expense', amountMinor: 75_00, accountId: late.id, occurredAt: '2026-03-02T00:00:00.000Z' }),
    ];
    expect(accountBalance(late, txs)).toBe(-75_00);
  });

  it('computes balances as of a date', () => {
    const txs = [
      tx({ type: 'income', amountMinor: 100_00, accountId: scb.id, occurredAt: '2026-03-01T00:00:00.000Z' }),
      tx({ type: 'income', amountMinor: 100_00, accountId: scb.id, occurredAt: '2026-04-01T00:00:00.000Z' }),
    ];
    expect(accountBalance(scb, txs, new Date('2026-03-15T00:00:00.000Z'))).toBe(1_100_00);
  });

  it('handles large values precisely', () => {
    const rich = account({ openingBalanceMinor: 900_000_000_000_00 });
    const txs = [tx({ type: 'income', amountMinor: 99_999_999_999_99, accountId: rich.id })];
    expect(accountBalance(rich, txs)).toBe(999_999_999_999_99);
  });

  it('builds a daily balance history', () => {
    const a = account({ openingBalanceMinor: 100_00, openingDate: '2026-03-01T00:00:00.000Z' });
    const txs = [tx({ type: 'expense', amountMinor: 10_00, accountId: a.id, occurredAt: '2026-03-02T05:00:00.000Z' })];
    const h = balanceHistory([a], txs, ['2026-02-28', '2026-03-01', '2026-03-02', '2026-03-03'], TZ);
    expect(h.map((p) => p.balanceMinor)).toEqual([0, 100_00, 90_00, 90_00]);
  });
});

describe('income and expense analytics', () => {
  const scb = account({ openingBalanceMinor: 0 });
  const cash = account({ type: 'cash' });
  const food = category({ id: 'cat-food', name: 'Food and drinks', kind: 'expense' });
  const exp = tx({ type: 'expense', amountMinor: 200_00, accountId: scb.id, categoryId: food.id });
  const txs = [
    tx({ type: 'income', amountMinor: 1_000_00, accountId: scb.id }),
    exp,
    tx({ type: 'refund', amountMinor: 50_00, accountId: scb.id, refundOf: exp.id }),
    tx({ type: 'transfer', amountMinor: 400_00, accountId: scb.id, toAccountId: cash.id }),
    tx({ type: 'adjustment', amountMinor: 999_00, accountId: scb.id }),
  ];

  it('excludes transfers and adjustments from income and expenses', () => {
    const s = flowSummary(txs, [scb, cash], { currency: 'THB', range: ALL });
    expect(s.incomeMinor).toBe(1_000_00);
    expect(s.expenseMinor).toBe(200_00);
    expect(s.refundMinor).toBe(50_00);
    expect(s.netSpendingMinor).toBe(150_00);
    expect(s.netCashFlowMinor).toBe(850_00);
  });

  it('nets refunds against the original expense’s category', () => {
    const flows = flowTransactions(txs, [scb, cash], { currency: 'THB', range: ALL });
    const cats = spendingByCategory(flows, txs, [food]);
    expect(cats).toEqual([{ key: 'cat-food', label: 'Food and drinks', valueMinor: 150_00, count: 2 }]);
  });

  it('filters by currency, account and date range', () => {
    const usd = account({ currency: 'USD' });
    const all = [...txs, tx({ type: 'expense', amountMinor: 5_00, accountId: usd.id })];
    expect(flowSummary(all, [scb, cash, usd], { currency: 'USD', range: ALL }).expenseMinor).toBe(5_00);
    expect(flowSummary(all, [scb, cash, usd], { currency: 'THB', range: ALL, accountIds: [cash.id] }).count).toBe(0);
    const r = resolveRange('custom', new Date(), TZ, { from: '2026-04-01', to: '2026-04-30' });
    expect(flowSummary(all, [scb, cash, usd], { currency: 'THB', range: r }).count).toBe(0);
  });

  it('assigns month-boundary transactions to the Bangkok month', () => {
    const a = account();
    const t1 = tx({ type: 'expense', amountMinor: 10_00, accountId: a.id, occurredAt: '2026-03-31T17:30:00.000Z' }); // 1 Apr BKK
    const t2 = tx({ type: 'expense', amountMinor: 20_00, accountId: a.id, occurredAt: '2026-03-31T16:30:00.000Z' }); // 31 Mar BKK
    const march = resolveRange('custom', new Date(), TZ, { from: '2026-03-01', to: '2026-03-31' });
    const april = resolveRange('custom', new Date(), TZ, { from: '2026-04-01', to: '2026-04-30' });
    expect(flowSummary([t1, t2], [a], { currency: 'THB', range: march }).expenseMinor).toBe(20_00);
    expect(flowSummary([t1, t2], [a], { currency: 'THB', range: april }).expenseMinor).toBe(10_00);
    const series = cashFlowSeries([t1, t2], resolveRange('custom', new Date(), TZ, { from: '2026-03-01', to: '2026-04-30' }), 'month', TZ);
    expect(series.map((p) => [p.key, p.spendingMinor])).toEqual([
      ['2026-03', 20_00],
      ['2026-04', 10_00],
    ]);
  });

  it('returns zeros for empty datasets', () => {
    const s = flowSummary([], [], { currency: 'THB', range: ALL });
    expect(s).toEqual({ incomeMinor: 0, expenseMinor: 0, refundMinor: 0, netSpendingMinor: 0, netCashFlowMinor: 0, count: 0 });
    expect(averageDailySpending(s, ALL, [], TZ)).toBe(0);
  });

  it('computes average daily spending and comparisons', () => {
    const a = account();
    const r = resolveRange('custom', new Date(), TZ, { from: '2026-03-01', to: '2026-03-10' });
    const flows = [tx({ type: 'expense', amountMinor: 100_01, accountId: a.id, occurredAt: '2026-03-05T05:00:00.000Z' })];
    const s = flowSummary(flows, [a], { currency: 'THB', range: r });
    expect(averageDailySpending(s, r, flows, TZ)).toBe(10_00);
    expect(compare(150, 100)).toEqual({ currentMinor: 150, previousMinor: 100, changeMinor: 50, changePercent: 50 });
    expect(compare(10, 0).changePercent).toBeNull();
  });
});

describe('reconciliation', () => {
  it('reports every component and matches when balances agree', () => {
    const scb = account({ openingBalanceMinor: 1_000_00 });
    const cash = account({ type: 'cash' });
    const txs = [
      tx({ type: 'income', amountMinor: 500_00, accountId: scb.id }),
      tx({ type: 'expense', amountMinor: 100_00, accountId: scb.id }),
      tx({ type: 'refund', amountMinor: 10_00, accountId: scb.id }),
      tx({ type: 'transfer', amountMinor: 200_00, accountId: scb.id, toAccountId: cash.id }),
      tx({ type: 'transfer', amountMinor: 50_00, accountId: cash.id, toAccountId: scb.id }),
      tx({ type: 'adjustment', amountMinor: -1_00, accountId: scb.id }),
    ];
    const asOf = new Date('2026-12-01T00:00:00.000Z');
    const b = computeBreakdown(scb, txs, asOf);
    expect(b).toMatchObject({
      openingBalanceMinor: 1_000_00,
      incomeMinor: 500_00,
      expenseMinor: 100_00,
      refundsMinor: 10_00,
      transfersOutMinor: 200_00,
      transfersInMinor: 50_00,
      adjustmentsMinor: -1_00,
      expectedMinor: 1_259_00,
      transactionCount: 6,
    });
    expect(reconcile(scb, txs, asOf, 1_259_00)).toMatchObject({ status: 'matched', differenceMinor: 0 });
    const off = reconcile(scb, txs, asOf, 1_250_00);
    expect(off.status).toBe('discrepancy');
    expect(off.differenceMinor).toBe(-9_00);
  });

  it('ignores transactions after the reconciliation time', () => {
    const a = account({ openingBalanceMinor: 0 });
    const txs = [tx({ type: 'income', amountMinor: 10_00, accountId: a.id, occurredAt: '2026-05-01T00:00:00.000Z' })];
    expect(computeBreakdown(a, txs, new Date('2026-04-30T00:00:00.000Z')).expectedMinor).toBe(0);
  });
});
