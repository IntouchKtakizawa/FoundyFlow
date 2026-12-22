import { describe, expect, it } from 'vitest';
import { monthlyComparison } from '../../src/domain/analytics';
import { buildMonthCalendar, spendingHeat } from '../../src/domain/calendar';
import { account, tx } from './fixtures';

const TZ = 'Asia/Bangkok';
const thb = account({ openingDate: '2025-01-01T00:00:00.000Z' });
const usd = account({ currency: 'USD', openingDate: '2025-01-01T00:00:00.000Z' });
const at = (day: string) => `${day}T05:00:00.000Z`;
const t = (type: 'income' | 'expense' | 'refund' | 'transfer' | 'adjustment', amountMinor: number, day: string, accountId = thb.id) =>
  tx({ type, amountMinor, accountId, occurredAt: at(day), ...(type === 'transfer' ? { toAccountId: usd.id, toAmountMinor: 100 } : {}) });

const run = (txs: Parameters<typeof monthlyComparison>[0], today: string, months = 3, currency = 'THB') =>
  monthlyComparison(txs, [thb, usd], { currency, months, today, timeZone: TZ });

describe('monthlyComparison', () => {
  it('returns every month, oldest first, across a year boundary', () => {
    const rows = run([], '2027-02-10', 6);
    expect(rows.map((r) => r.key)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
    expect(rows.every((r) => r.incomeMinor === 0 && r.income.changePercent === null)).toBe(true);
  });

  it('nets refunds and ignores transfers, adjustments and other currencies', () => {
    const txs = [
      t('income', 100_00, '2026-03-02'),
      t('expense', 40_00, '2026-03-03'),
      t('refund', 50_00, '2026-03-04'),
      t('transfer', 999_00, '2026-03-05'),
      t('adjustment', 999_00, '2026-03-06'),
      t('expense', 7_00, '2026-03-07', usd.id),
    ];
    const march = run(txs, '2026-03-31').at(-1)!;
    expect(march).toMatchObject({ incomeMinor: 100_00, spendingMinor: -10_00, netMinor: 110_00, partial: false });
    expect(run(txs, '2026-03-31', 3, 'USD').at(-1)).toMatchObject({ incomeMinor: 0, spendingMinor: 7_00 });
  });

  it('compares the first row with the month before the window', () => {
    const rows = run([t('expense', 100, '2025-12-15'), t('expense', 150, '2026-01-15')], '2026-03-31');
    expect(rows[0]).toMatchObject({ key: '2026-01', spendingMinor: 150 });
    expect(rows[0]!.spending).toMatchObject({ previousMinor: 100, changeMinor: 50, changePercent: 50 });
  });

  it('compares a running month with the same days of the month before', () => {
    const rows = run([t('expense', 100, '2026-02-05'), t('expense', 900, '2026-02-25'), t('expense', 120, '2026-03-04')], '2026-03-10');
    const march = rows.at(-1)!;
    expect(march).toMatchObject({ partial: true, from: '2026-03-01', to: '2026-03-10', spendingMinor: 120 });
    expect(march.spending).toMatchObject({ previousMinor: 100, changePercent: 20 });
    // The completed month itself keeps its full total.
    expect(rows.at(-2)!.spendingMinor).toBe(1000);
  });

  it('clips the comparison to a shorter previous month', () => {
    const march = run([t('expense', 100, '2026-02-28'), t('expense', 100, '2026-03-29')], '2026-03-30').at(-1)!;
    expect(march.spending.previousMinor).toBe(100);
  });

  it('ignores entries dated before the account opening date', () => {
    const late = account({ openingDate: at('2026-03-05') });
    const rows = monthlyComparison([t('expense', 500, '2026-03-01', late.id)], [late], { currency: 'THB', months: 1, today: '2026-03-31', timeZone: TZ });
    expect(rows[0]!.spendingMinor).toBe(0);
  });
});

describe('spendingHeat', () => {
  const heatOf = (txs: Parameters<typeof buildMonthCalendar>[0]) =>
    spendingHeat(buildMonthCalendar(txs, [thb], { month: '2026-03', currency: 'THB', timeZone: TZ, today: '2026-03-10' }).flat());

  it('ranks spending days so one large day does not flatten the rest', () => {
    const heat = heatOf([t('expense', 10, '2026-03-01'), t('expense', 20, '2026-03-02'), t('expense', 30, '2026-03-03'), t('expense', 1_000_000, '2026-03-04')]);
    expect(['01', '02', '03', '04'].map((d) => heat.get(`2026-03-${d}`))).toEqual([1, 2, 3, 4]);
  });

  it('gives equal amounts the same level and skips income, net refunds and other months', () => {
    const heat = heatOf([
      t('expense', 50, '2026-03-05'),
      t('expense', 50, '2026-03-06'),
      t('income', 90, '2026-03-07'),
      t('refund', 90, '2026-03-08'),
      t('expense', 50, '2026-02-28'),
    ]);
    expect([...heat]).toEqual([
      ['2026-03-05', 4],
      ['2026-03-06', 4],
    ]);
  });
});
