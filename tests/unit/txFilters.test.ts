import { describe, expect, it } from 'vitest';
import { dayTotals, effectiveRange, filterTransactions, readFilters, validDayKey } from '../../src/features/transactions/filters';
import { duplicateDraft } from '../../src/features/transactions/drafts';
import { resolveRange } from '../../src/lib/dates';
import type { Transaction } from '../../src/types/schemas';

const TZ = 'Asia/Bangkok';
const tx = (patch: Partial<Transaction>): Transaction =>
  ({
    id: 'a',
    type: 'expense',
    amountMinor: 10000,
    accountId: 'thb',
    tags: [],
    occurredAt: '2026-03-10T05:00:00.000Z',
    createdAt: '2026-03-10T05:00:00.000Z',
    updatedAt: '2026-03-10T05:00:00.000Z',
    rev: 1,
    ...patch,
  }) as Transaction;
const currencyOf = (id: string) => (id === 'jpy' ? 'JPY' : 'THB');
const opts = { range: resolveRange('all', new Date('2026-04-01T00:00:00Z'), TZ), timeZone: TZ, currencyOf };
const filters = (query: string, local = { q: '', min: '', max: '' }) => readFilters(new URLSearchParams(query), local);
const ids = (rows: Transaction[]) => rows.map((t) => t.id);

describe('transaction filters', () => {
  const rows = [
    tx({ id: 'food', categoryId: 'c1', tags: ['Trip'] }),
    tx({ id: 'none' }),
    tx({ id: 'xfer', type: 'transfer', toAccountId: 'jpy' }),
    tx({ id: 'yen', accountId: 'jpy', type: 'income', amountMinor: 500, occurredAt: '2026-02-01T05:00:00.000Z' }),
  ];

  it('combines multiple categories, types, accounts and tags', () => {
    expect(ids(filterTransactions(rows, filters('category=c1,__none__'), opts))).toEqual(['food', 'none', 'yen']);
    expect(ids(filterTransactions(rows, filters('category=__none__&type=expense'), opts))).toEqual(['none']);
    expect(ids(filterTransactions(rows, filters('account=jpy'), opts))).toEqual(['xfer', 'yen']);
    expect(ids(filterTransactions(rows, filters('tag=trip'), opts))).toEqual(['food']);
  });

  it('matches what analytics drills into', () => {
    const drill = [
      tx({ id: 'exp', categoryId: 'c1' }),
      tx({ id: 'inherit', type: 'refund', refundOf: 'exp' }),
      tx({ id: 'inc', type: 'income' }),
      tx({ id: 'yen', accountId: 'jpy', categoryId: 'c1' }),
      tx({ id: 'loose' }),
    ];
    expect(ids(filterTransactions(drill, filters('category=c1&type=expense,refund&currency=THB'), opts))).toEqual(['exp', 'inherit']);
    expect(ids(filterTransactions(drill, filters('category=__none__&type=expense,refund&currency=THB'), opts))).toEqual(['loose']);
    // A month drill into an income category keeps its income.
    const salary = [tx({ id: 'pay', type: 'income', categoryId: 'salary' })];
    expect(ids(filterTransactions(salary, filters('category=salary&type=income,expense,refund'), opts))).toEqual(['pay']);
  });

  it('compares amounts in each account currency', () => {
    expect(ids(filterTransactions(rows, filters('', { q: '', min: '100', max: '' }), opts))).toEqual(['food', 'none', 'xfer', 'yen']);
    expect(ids(filterTransactions(rows, filters('', { q: '', min: '', max: '99' }), opts))).toEqual([]);
  });

  it('lets from/to override the header range, in the user time zone', () => {
    expect(ids(filterTransactions(rows, filters('from=2026-02-01&to=2026-02-01'), opts))).toEqual(['yen']);
    expect(effectiveRange({ from: '', to: '' }, opts.range, TZ)).toBe(opts.range);
    expect(validDayKey('2026-02-30')).toBe('');
    expect(validDayKey('nonsense')).toBe('');
  });

  it('totals days per currency, netting refunds and ignoring transfers', () => {
    const totals = dayTotals(
      [...rows, tx({ id: 'ref', type: 'refund', amountMinor: 2500 }), tx({ id: 'adj', type: 'adjustment', amountMinor: 999 }), tx({ id: 'y2', accountId: 'jpy', amountMinor: 100 })],
      TZ,
      currencyOf,
    );
    expect(totals.get('2026-03-10')).toEqual([
      { currency: 'THB', netMinor: -17500 },
      { currency: 'JPY', netMinor: -100 },
    ]);
  });

  it('duplicates without identity or import and schedule links', () => {
    const copy = duplicateDraft(tx({ recurringId: 'r', recurringDate: '2026-03-10', importFingerprint: 'f' }), new Date('2026-03-11T00:00:00Z'));
    expect(copy.occurredAt).toBe('2026-03-11T00:00:00.000Z');
    for (const key of ['id', 'rev', 'createdAt', 'updatedAt', 'recurringId', 'recurringDate', 'importFingerprint']) expect(copy).not.toHaveProperty(key);
  });
});

describe('chart drill-downs', () => {
  it('leaves out entries dated before the account opened, as the charts do', () => {
    const early = { id: 'early', type: 'expense', accountId: 'a', amountMinor: 100, occurredAt: '2026-03-10T05:00:00.000Z', tags: [] };
    const later = { ...early, id: 'later', occurredAt: '2026-03-20T05:00:00.000Z' };
    const run = (query: string) =>
      filterTransactions([early, later] as never, filters(query), {
        range: { start: null, end: new Date(8640000000000000), fromKey: null, toKey: '9999-12-31' },
        timeZone: 'Asia/Bangkok',
        currencyOf: () => 'THB',
        openingDateOf: () => '2026-03-15T00:00:00.000Z',
      }).map((t) => t.id);
    expect(run('')).toEqual(['early', 'later']);
    expect(run('counted=1')).toEqual(['later']);
  });
});
