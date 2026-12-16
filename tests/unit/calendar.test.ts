import { describe, expect, it } from 'vitest';
import { buildMonthCalendar, daySummary, defaultInstantOnDay, monthBounds, monthSummary, shiftMonth, transactionsOnDay } from '../../src/domain/calendar';
import { account, tx } from './fixtures';

const TZ = 'Asia/Bangkok'; // UTC+7, no DST

describe('month helpers', () => {
  it('computes bounds including leap years', () => {
    expect(monthBounds('2028-02')).toEqual({ first: '2028-02-01', last: '2028-02-29' });
    expect(monthBounds('2026-02')).toEqual({ first: '2026-02-01', last: '2026-02-28' });
  });
  it('shifts across year boundaries', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-03', -14)).toBe('2025-01');
  });
});

describe('buildMonthCalendar', () => {
  const thb = account({ currency: 'THB' });
  const usd = account({ currency: 'USD' });
  const accounts = [thb, usd];

  it('lays out whole Monday-first weeks with neighbouring days', () => {
    // March 2026 starts on a Sunday and ends on a Tuesday.
    const weeks = buildMonthCalendar([], accounts, { month: '2026-03', currency: 'THB', timeZone: TZ, today: '2026-03-10' });
    expect(weeks[0]![0]!.key).toBe('2026-02-23');
    expect(weeks[0]![6]!.key).toBe('2026-03-01');
    expect(weeks.at(-1)!.at(-1)!.key).toBe('2026-04-05');
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks[0]![0]!.inMonth).toBe(false);
    expect(weeks.flat().filter((d) => d.isToday).map((d) => d.key)).toEqual(['2026-03-10']);
  });

  it('assigns transactions to the local day across the month boundary', () => {
    // 17:30 UTC on 31 Jan is 00:30 on 1 Feb in Bangkok.
    const late = tx({ type: 'expense', amountMinor: 120_00, accountId: thb.id, occurredAt: '2026-01-31T17:30:00.000Z' });
    // 16:59 UTC on 31 Jan is still 23:59 on 31 Jan in Bangkok.
    const early = tx({ type: 'income', amountMinor: 500_00, accountId: thb.id, occurredAt: '2026-01-31T16:59:00.000Z' });
    const feb = buildMonthCalendar([late, early], accounts, { month: '2026-02', currency: 'THB', timeZone: TZ, today: '2026-02-10' }).flat();
    const feb1 = feb.find((d) => d.key === '2026-02-01')!;
    const jan31 = feb.find((d) => d.key === '2026-01-31')!;
    expect(feb1.flows.netSpendingMinor).toBe(120_00);
    expect(feb1.flows.incomeMinor).toBe(0);
    expect(jan31.flows.incomeMinor).toBe(500_00);
    expect(jan31.inMonth).toBe(false);
    expect(monthSummary([late, early], accounts, '2026-02', 'THB', TZ).netSpendingMinor).toBe(120_00);
    expect(monthSummary([late, early], accounts, '2026-01', 'THB', TZ).incomeMinor).toBe(500_00);
  });

  it('uses flow rules: transfers and adjustments counted but not totalled, refunds net off, other currencies excluded', () => {
    const at = '2026-03-10T05:00:00.000Z';
    const txs = [
      tx({ type: 'expense', amountMinor: 300_00, accountId: thb.id, occurredAt: at }),
      tx({ type: 'refund', amountMinor: 50_00, accountId: thb.id, occurredAt: at }),
      tx({ type: 'income', amountMinor: 1_000_00, accountId: thb.id, occurredAt: at }),
      tx({ type: 'transfer', amountMinor: 200_00, accountId: thb.id, toAccountId: usd.id, toAmountMinor: 6_00, occurredAt: at }),
      tx({ type: 'adjustment', amountMinor: -10_00, accountId: thb.id, occurredAt: at }),
      tx({ type: 'expense', amountMinor: 9_00, accountId: usd.id, occurredAt: at }),
    ];
    const day = buildMonthCalendar(txs, accounts, { month: '2026-03', currency: 'THB', timeZone: TZ, today: '2026-03-10' })
      .flat()
      .find((d) => d.key === '2026-03-10')!;
    expect(day.count).toBe(6);
    expect(day.flows.incomeMinor).toBe(1_000_00);
    expect(day.flows.netSpendingMinor).toBe(250_00);
    expect(day.flows.netCashFlowMinor).toBe(750_00);
    expect(daySummary(txs, accounts, '2026-03-10', 'THB', TZ)).toEqual(day.flows);
  });
});

describe('transactionsOnDay', () => {
  it('returns the local day newest first and excludes the next local day', () => {
    const a = account();
    const t1 = tx({ type: 'expense', amountMinor: 1, accountId: a.id, occurredAt: '2026-03-09T17:00:00.000Z' }); // 00:00 10 Mar
    const t2 = tx({ type: 'expense', amountMinor: 2, accountId: a.id, occurredAt: '2026-03-10T16:59:59.000Z' }); // 23:59 10 Mar
    const t3 = tx({ type: 'expense', amountMinor: 3, accountId: a.id, occurredAt: '2026-03-10T17:00:00.000Z' }); // 00:00 11 Mar
    expect(transactionsOnDay([t1, t2, t3], '2026-03-10', TZ).map((t) => t.amountMinor)).toEqual([2, 1]);
  });
});

describe('defaultInstantOnDay', () => {
  it('uses midday for other days and the current time for today, in the zone', () => {
    const now = new Date('2026-12-16T15:20:00.000Z'); // 22:20 in Bangkok
    expect(defaultInstantOnDay('2026-12-01', TZ, now)).toBe('2026-12-01T05:00:00.000Z');
    expect(defaultInstantOnDay('2026-12-16', TZ, now)).toBe('2026-12-16T15:20:00.000Z');
    // 18:00 UTC on 16 Dec is already 17 Dec in Bangkok.
    const lateUtc = new Date('2026-12-16T18:05:00.000Z');
    expect(defaultInstantOnDay('2026-12-17', TZ, lateUtc)).toBe('2026-12-16T18:05:00.000Z');
    expect(defaultInstantOnDay('2026-12-17', 'America/New_York', now)).toBe('2026-12-17T17:00:00.000Z');
  });
});
