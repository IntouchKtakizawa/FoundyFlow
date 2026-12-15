import { describe, expect, it } from 'vitest';
import { budgetHistory, budgetProgress } from '../../src/domain/budgets';
import { annualEquivalent, monthlyEquivalent, nextDue, occurrencesBetween, upcomingOccurrences } from '../../src/domain/recurring';
import { findDuplicateGroups, possibleDuplicatesOf } from '../../src/domain/duplicates';
import { matchRule, suggestCategory } from '../../src/domain/categorize';
import { runAudit, withStates } from '../../src/domain/audit';
import { defaultCategoryRecords, defaultRuleRecords } from '../../src/domain/defaults';
import { parseEntity } from '../../src/types/schemas';
import { account, category, recurring, tx } from './fixtures';

const TZ = 'Asia/Bangkok';
const T0 = '2026-01-01T00:00:00.000Z';

describe('budgets', () => {
  const a = account();
  const food = category({ id: 'cat-food', name: 'Food', kind: 'expense' });
  const budget = (over: Record<string, unknown> = {}) =>
    parseEntity('budgets', { id: 'b1', name: 'Food', categoryId: food.id, currency: 'THB', amountMinor: 1_000_00, period: 'monthly', createdAt: T0, updatedAt: T0, rev: 1, ...over });
  const now = new Date('2026-03-20T05:00:00.000Z');

  it('computes spent, remaining and state net of refunds', () => {
    const e = tx({ type: 'expense', amountMinor: 900_00, accountId: a.id, categoryId: food.id, occurredAt: '2026-03-05T05:00:00.000Z' });
    const txs = [
      e,
      tx({ type: 'refund', amountMinor: 100_00, accountId: a.id, refundOf: e.id, occurredAt: '2026-03-06T05:00:00.000Z' }),
      tx({ type: 'expense', amountMinor: 999_00, accountId: a.id, categoryId: 'cat-other', occurredAt: '2026-03-06T05:00:00.000Z' }),
      tx({ type: 'expense', amountMinor: 500_00, accountId: a.id, categoryId: food.id, occurredAt: '2026-02-27T05:00:00.000Z' }),
    ];
    const p = budgetProgress(budget(), txs, [a], now, TZ);
    expect(p.spentMinor).toBe(800_00);
    expect(p.remainingMinor).toBe(200_00);
    expect(p.percent).toBe(80);
    expect(p.state).toBe('warning');
    expect(p.period.fromKey).toBe('2026-03-01');
    expect(p.period.toKey).toBe('2026-03-31');
  });

  it('handles overall budgets, overspending and empty periods', () => {
    const txs = [tx({ type: 'expense', amountMinor: 1_200_00, accountId: a.id, occurredAt: '2026-03-02T05:00:00.000Z' })];
    const overall = budgetProgress(budget({ categoryId: undefined }), txs, [a], now, TZ);
    expect(overall.state).toBe('over');
    expect(overall.remainingMinor).toBe(-200_00);
    expect(budgetProgress(budget(), [], [a], now, TZ)).toMatchObject({ spentMinor: 0, state: 'ok', percent: 0 });
  });

  it('supports custom periods and history', () => {
    const custom = budget({ period: 'custom', startDate: '2026-03-10', endDate: '2026-03-12', categoryId: undefined });
    const txs = [
      tx({ type: 'expense', amountMinor: 10_00, accountId: a.id, occurredAt: '2026-03-09T16:59:00.000Z' }), // 9 Mar 23:59 BKK
      tx({ type: 'expense', amountMinor: 20_00, accountId: a.id, occurredAt: '2026-03-09T17:00:00.000Z' }), // 10 Mar 00:00 BKK
      tx({ type: 'expense', amountMinor: 40_00, accountId: a.id, occurredAt: '2026-03-12T16:59:00.000Z' }),
    ];
    expect(budgetProgress(custom, txs, [a], now, TZ).spentMinor).toBe(60_00);
    const hist = budgetHistory(budget({ categoryId: undefined }), txs, [a], now, TZ, 3);
    expect(hist.map((h) => h.period.fromKey)).toEqual(['2025-12-01', '2026-01-01', '2026-02-01']);
    expect(() => budget({ period: 'custom' })).toThrow();
  });
});

describe('recurring payments', () => {
  const a = account();

  it('generates monthly occurrences clamped to month end', () => {
    const r = recurring({ accountId: a.id, startDate: '2026-01-31' });
    expect(occurrencesBetween(r, '2026-01-01', '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('supports weekly, quarterly, annual and custom intervals and end dates', () => {
    expect(occurrencesBetween(recurring({ accountId: a.id, frequency: 'weekly', startDate: '2026-03-02' }), '2026-03-01', '2026-03-20')).toEqual([
      '2026-03-02',
      '2026-03-09',
      '2026-03-16',
    ]);
    expect(occurrencesBetween(recurring({ accountId: a.id, frequency: 'quarterly', startDate: '2026-01-15' }), '2026-01-01', '2026-12-31')).toHaveLength(4);
    expect(occurrencesBetween(recurring({ accountId: a.id, frequency: 'annually', startDate: '2024-02-29' }), '2025-01-01', '2028-12-31')).toEqual([
      '2025-02-28',
      '2026-02-28',
      '2027-02-28',
      '2028-02-29',
    ]);
    expect(occurrencesBetween(recurring({ accountId: a.id, frequency: 'custom', intervalDays: 10, startDate: '2026-03-01', endDate: '2026-03-25' }), '2026-03-01', '2026-04-30')).toEqual([
      '2026-03-01',
      '2026-03-11',
      '2026-03-21',
    ]);
    expect(() => recurring({ accountId: a.id, frequency: 'custom' })).toThrow();
  });

  it('estimates monthly and annual totals', () => {
    expect(monthlyEquivalent({ frequency: 'weekly', amountMinor: 100_00 })).toBe(433_33);
    expect(monthlyEquivalent({ frequency: 'quarterly', amountMinor: 300_00 })).toBe(100_00);
    expect(monthlyEquivalent({ frequency: 'annually', amountMinor: 1_200_00 })).toBe(100_00);
    expect(annualEquivalent({ frequency: 'monthly', amountMinor: 129_00 })).toBe(1_548_00);
    expect(annualEquivalent({ frequency: 'custom', amountMinor: 10_00, intervalDays: 14 })).toBe(260_89);
  });

  it('finds the next due occurrence and treats matches, links and skips as settled', () => {
    const r = recurring({ accountId: a.id, startDate: '2026-01-15', amountMinor: 129_00 });
    const today = '2026-03-20';
    // Jan paid by a matching unlinked transaction (±5 days, same merchant), Feb linked, Mar skipped.
    const txs = [
      tx({ type: 'expense', amountMinor: 129_00, accountId: a.id, merchant: 'spotify ', occurredAt: '2026-01-17T05:00:00.000Z' }),
      tx({ type: 'expense', amountMinor: 129_00, accountId: a.id, recurringId: r.id, recurringDate: '2026-02-15', occurredAt: '2026-02-20T05:00:00.000Z' }),
    ];
    const skipped = { ...r, skippedDates: ['2026-03-15'] };
    expect(nextDue(skipped, txs, today, TZ, 90)?.date).toBe('2026-04-15');
    const o = nextDue(r, txs, today, TZ, 90);
    expect(o).toMatchObject({ date: '2026-03-15', state: 'overdue' });
    const up = upcomingOccurrences([r], txs, today, TZ, 30, 90);
    expect(up.map((u) => `${u.date}:${u.state}`)).toEqual(['2026-03-15:overdue', '2026-04-15:upcoming']);
    expect(nextDue({ ...r, active: false }, txs, today, TZ)).toBeNull();
  });
});

describe('duplicate detection', () => {
  const a = account();
  it('groups identical entries recorded within minutes, including identical import timestamps', () => {
    const t1 = tx({ type: 'expense', amountMinor: 85_00, accountId: a.id, merchant: 'Sukiya', occurredAt: '2026-03-10T05:00:00.000Z' });
    const t2 = tx({ type: 'expense', amountMinor: 85_00, accountId: a.id, merchant: 'SUKIYA', occurredAt: '2026-03-10T05:04:00.000Z' });
    const t3 = tx({ type: 'expense', amountMinor: 85_00, accountId: a.id, merchant: 'Sukiya', occurredAt: '2026-03-12T05:00:00.000Z' });
    const t4 = tx({ type: 'expense', amountMinor: 86_00, accountId: a.id, merchant: 'Sukiya', occurredAt: '2026-03-10T05:00:00.000Z' });
    const imp1 = tx({ type: 'expense', amountMinor: 250_00, accountId: a.id, merchant: 'Shopee', occurredAt: '2026-03-11T05:00:00.000Z' });
    const imp2 = tx({ type: 'expense', amountMinor: 250_00, accountId: a.id, merchant: 'Shopee', occurredAt: '2026-03-11T05:00:00.000Z' });
    const groups = findDuplicateGroups([t1, t2, t3, t4, imp1, imp2]);
    expect(groups.map((g) => g.map((t) => t.id)).sort()).toEqual([[t1.id, t2.id], [imp1.id, imp2.id]].sort());
    expect(findDuplicateGroups([])).toEqual([]);
  });

  it('does not report routine repeats such as the same fare every morning or a return trip', () => {
    const fares = [
      tx({ type: 'expense', amountMinor: 44_00, accountId: a.id, merchant: 'BTS Skytrain', occurredAt: '2026-03-09T01:10:00.000Z' }),
      tx({ type: 'expense', amountMinor: 44_00, accountId: a.id, merchant: 'BTS Skytrain', occurredAt: '2026-03-09T11:30:00.000Z' }),
      tx({ type: 'expense', amountMinor: 44_00, accountId: a.id, merchant: 'BTS Skytrain', occurredAt: '2026-03-10T01:05:00.000Z' }),
      tx({ type: 'expense', amountMinor: 44_00, accountId: a.id, merchant: 'BTS Skytrain', occurredAt: '2026-03-11T01:02:00.000Z' }),
    ];
    expect(findDuplicateGroups(fares)).toEqual([]);
  });

  it('warns in the editor over a slightly longer window', () => {
    const t1 = tx({ type: 'expense', amountMinor: 85_00, accountId: a.id, merchant: 'Sukiya', occurredAt: '2026-03-10T05:00:00.000Z' });
    const later = tx({ type: 'expense', amountMinor: 85_00, accountId: a.id, merchant: 'Sukiya', occurredAt: '2026-03-10T09:00:00.000Z' });
    expect(possibleDuplicatesOf({ ...t1, id: 'new', occurredAt: '2026-03-10T06:30:00.000Z' }, [t1, later]).map((t) => t.id)).toEqual([t1.id]);
    expect(possibleDuplicatesOf({ ...t1, id: 'new', occurredAt: '2026-03-11T05:00:00.000Z' }, [t1, later])).toEqual([]);
  });
});

describe('rule-based categorisation', () => {
  const cats = defaultCategoryRecords(T0);
  const rules = defaultRuleRecords(T0);
  it('maps known merchants', () => {
    expect(suggestCategory('Sukiya Siam Square', rules, cats)).toBe('cat-food');
    expect(suggestCategory('BTS Skytrain', rules, cats)).toBe('cat-transport');
    expect(suggestCategory('GitHub, Inc.', rules, cats)).toBe('cat-technology');
    expect(suggestCategory('Spotify', rules, cats)).toBe('cat-subscriptions');
    expect(suggestCategory('Unknown shop', rules, cats)).toBeUndefined();
    expect(suggestCategory(undefined, rules, cats)).toBeUndefined();
  });
  it('prefers higher-priority user rules and skips archived categories', () => {
    const user = parseEntity('rules', { id: 'r-user', pattern: 'sukiya', match: 'contains', categoryId: 'cat-personal', priority: 200, createdAt: T0, updatedAt: T0, rev: 1 });
    expect(matchRule('Sukiya', [...rules, user], cats)?.id).toBe('r-user');
    const archived = cats.map((c) => (c.id === 'cat-personal' ? { ...c, archived: true } : c));
    expect(suggestCategory('Sukiya', [...rules, user], archived)).toBe('cat-food');
  });
});

describe('audit engine', () => {
  const now = new Date('2026-03-20T05:00:00.000Z');
  const cats = defaultCategoryRecords(T0);
  const base = { categories: cats, recurring: [], reconciliations: [], now, timeZone: TZ };

  it('produces no findings for a clean ledger', () => {
    const a = account({ openingBalanceMinor: 1_000_00 });
    const txs = [tx({ type: 'expense', amountMinor: 10_00, accountId: a.id, categoryId: 'cat-food', merchant: 'Sukiya' })];
    expect(runAudit({ ...base, accounts: [a], transactions: txs })).toEqual([]);
  });

  it('detects each finding type with deterministic ids', () => {
    const scb = account({ name: 'SCB', openingBalanceMinor: 100_00 });
    const cash = account({ name: 'Cash', type: 'cash', openingBalanceMinor: 0 });
    const usd = account({ name: 'USD', currency: 'USD' });
    const typical = Array.from({ length: 12 }, (_, i) =>
      tx({ type: 'expense', amountMinor: 50_00 + i * 100, accountId: scb.id, categoryId: 'cat-food', merchant: `Shop ${i}`, occurredAt: `2026-02-${String(i + 1).padStart(2, '0')}T05:00:00.000Z` }),
    );
    const huge = tx({ type: 'expense', amountMinor: 20_000_00, accountId: scb.id, categoryId: 'cat-shopping', merchant: 'Big store' });
    const dupA = tx({ type: 'expense', amountMinor: 85_00, accountId: scb.id, merchant: 'Sukiya', categoryId: 'cat-food' });
    const dupB = tx({ type: 'expense', amountMinor: 85_00, accountId: scb.id, merchant: 'Sukiya', categoryId: 'cat-food' });
    const noCat = tx({ type: 'expense', amountMinor: 12_00, accountId: scb.id, merchant: 'Kiosk' });
    const income = tx({ type: 'income', amountMinor: 30_000_00, accountId: scb.id });
    const badTransfer = tx({ type: 'transfer', amountMinor: 10_00, accountId: scb.id, toAccountId: usd.id });
    const future = tx({ type: 'expense', amountMinor: 5_00, accountId: scb.id, categoryId: 'cat-food', merchant: 'Later', occurredAt: '2026-06-01T00:00:00.000Z' });
    const cashSpend = tx({ type: 'expense', amountMinor: 40_00, accountId: cash.id, categoryId: 'cat-food', merchant: 'Market' });
    const orphanRefund = tx({ type: 'refund', amountMinor: 5_00, accountId: scb.id, refundOf: 'missing-tx' });
    const rec = recurring({ accountId: scb.id, startDate: '2026-02-01', name: 'Netflix', merchant: 'Netflix' });
    const recon = parseEntity('reconciliations', {
      id: 'rcn-1', accountId: scb.id, currency: 'THB', asOf: '2026-03-01T00:00:00.000Z', actualMinor: 1,
      breakdown: { openingBalanceMinor: 0, incomeMinor: 0, expenseMinor: 0, transfersInMinor: 0, transfersOutMinor: 0, refundsMinor: 0, adjustmentsMinor: 0, expectedMinor: 0, transactionCount: 0 },
      differenceMinor: 1, status: 'discrepancy', createdAt: T0, updatedAt: T0, rev: 1,
    });
    const input = {
      ...base,
      accounts: [scb, cash, usd],
      transactions: [...typical, huge, dupA, dupB, noCat, income, badTransfer, future, cashSpend, orphanRefund],
      recurring: [rec],
      reconciliations: [recon],
    };
    const findings = runAudit(input);
    const types = new Set(findings.map((f) => f.type));
    for (const t of ['duplicate', 'missing_category', 'uncategorised_income', 'large_transaction', 'inconsistent_transfer', 'inconsistent_refund', 'unresolved_discrepancy', 'invalid_date', 'missed_recurring', 'negative_balance'])
      expect(types, t).toContain(t);
    // Critical first
    expect(findings[0]!.severity).toBe('critical');
    // Cash going negative is critical
    expect(findings.find((f) => f.type === 'negative_balance' && f.accountId === cash.id)?.severity).toBe('critical');
    // Every finding explains itself and recommends an action
    for (const f of findings) {
      expect(f.explanation.length).toBeGreaterThan(20);
      expect(f.recommendedAction.length).toBeGreaterThan(10);
      expect(f.explanation.toLowerCase()).not.toContain('fraud');
    }
    // Deterministic: same input, same ids
    expect(runAudit(input).map((f) => f.id)).toEqual(findings.map((f) => f.id));
    // Missed recurring for Feb and Mar
    expect(findings.filter((f) => f.type === 'missed_recurring').map((f) => f.facts?.date).sort()).toEqual(['2026-02-01', '2026-03-01']);
  });

  it('judges large expenses against their own category and skips recurring-linked ones', () => {
    const a = account({ openingBalanceMinor: 1_000_000_00 });
    const food = Array.from({ length: 12 }, (_, i) =>
      tx({ type: 'expense', amountMinor: 60_00 + i * 100, accountId: a.id, categoryId: 'cat-food', merchant: 'Lunch', occurredAt: `2026-02-${String(i + 1).padStart(2, '0')}T05:00:00.000Z` }),
    );
    // Shopping is usually ~1,000: a 1,500 purchase is normal there even though it is 20× a lunch.
    const shopping = Array.from({ length: 10 }, (_, i) =>
      tx({ type: 'expense', amountMinor: 900_00 + i * 2000, accountId: a.id, categoryId: 'cat-shopping', merchant: `Store ${i}`, occurredAt: `2026-02-${String(i + 10).padStart(2, '0')}T09:00:00.000Z` }),
    );
    const normalShopping = tx({ type: 'expense', amountMinor: 1_500_00, accountId: a.id, categoryId: 'cat-shopping', merchant: 'Shopee', occurredAt: '2026-03-01T09:00:00.000Z' });
    const typo = tx({ type: 'expense', amountMinor: 6_500_00, accountId: a.id, categoryId: 'cat-food', merchant: 'Lunch', occurredAt: '2026-03-02T05:00:00.000Z' });
    const rent = tx({ type: 'expense', amountMinor: 9_000_00, accountId: a.id, categoryId: 'cat-other-out', merchant: 'Rent', recurringId: 'rec-rent', recurringDate: '2026-03-01', occurredAt: '2026-03-01T03:00:00.000Z' });
    const findings = runAudit({ ...base, accounts: [a], transactions: [...food, ...shopping, normalShopping, typo, rent] });
    const large = findings.filter((f) => f.type === 'large_transaction').flatMap((f) => f.relatedTransactionIds);
    expect(large).toEqual([typo.id]);
    expect(findings.find((f) => f.type === 'large_transaction')!.explanation).toContain('Food');
  });

  it('treats a later matching reconciliation as superseding a discrepancy', () => {
    const a = account();
    const mk = (id: string, asOf: string, status: 'matched' | 'discrepancy') =>
      parseEntity('reconciliations', {
        id, accountId: a.id, currency: 'THB', asOf, actualMinor: 0,
        breakdown: { openingBalanceMinor: 0, incomeMinor: 0, expenseMinor: 0, transfersInMinor: 0, transfersOutMinor: 0, refundsMinor: 0, adjustmentsMinor: 0, expectedMinor: 0, transactionCount: 0 },
        differenceMinor: status === 'matched' ? 0 : 5, status, createdAt: T0, updatedAt: T0, rev: 1,
      });
    const f = runAudit({ ...base, accounts: [a], transactions: [], reconciliations: [mk('r1', '2026-02-01T00:00:00.000Z', 'discrepancy'), mk('r2', '2026-03-01T00:00:00.000Z', 'matched')] });
    expect(f.filter((x) => x.type === 'unresolved_discrepancy')).toHaveLength(0);
  });

  it('attaches stored review states', () => {
    const a = account({ type: 'cash' });
    const findings = runAudit({ ...base, accounts: [a], transactions: [tx({ type: 'expense', amountMinor: 1_00, accountId: a.id, categoryId: 'cat-food' })] });
    const state = parseEntity('findingStates', { id: findings[0]!.id, findingType: findings[0]!.type, status: 'dismissed', detectedAt: T0, createdAt: T0, updatedAt: T0, rev: 1 });
    const reviewed = withStates(findings, [state]);
    expect(reviewed[0]!.status).toBe('dismissed');
    expect(withStates(findings, [])[0]!.status).toBe('open');
  });
});
