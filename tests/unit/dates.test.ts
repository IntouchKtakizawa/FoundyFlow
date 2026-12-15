import { describe, expect, it } from 'vitest';
import {
  addMonths,
  dayKey,
  fromLocalInputValue,
  inRange,
  previousRange,
  resolveRange,
  toLocalInputValue,
  weekStartKey,
  zonedToUtc,
} from '../../src/lib/dates';

const TZ = 'Asia/Bangkok';

describe('dates (Asia/Bangkok)', () => {
  it('maps instants to Bangkok calendar days', () => {
    // 2026-03-31T18:30Z is 1 April 01:30 in Bangkok (UTC+7)
    expect(dayKey('2026-03-31T18:30:00Z', TZ)).toBe('2026-04-01');
    expect(dayKey('2026-03-31T16:59:59Z', TZ)).toBe('2026-03-31');
  });

  it('converts wall time to UTC', () => {
    expect(zonedToUtc(2026, 4, 1, 0, 0, 0, TZ).toISOString()).toBe('2026-03-31T17:00:00.000Z');
    expect(fromLocalInputValue('2026-04-01T09:15', TZ)).toBe('2026-04-01T02:15:00.000Z');
    expect(toLocalInputValue('2026-04-01T02:15:00.000Z', TZ)).toBe('2026-04-01T09:15');
  });

  it('handles DST zones correctly', () => {
    expect(zonedToUtc(2026, 7, 1, 0, 0, 0, 'Europe/London').toISOString()).toBe('2026-06-30T23:00:00.000Z');
  });

  it('clamps month arithmetic to month end while keeping the anchor', () => {
    expect(addMonths('2026-01-31', 1, 31)).toBe('2026-02-28');
    expect(addMonths('2026-01-31', 2, 31)).toBe('2026-03-31');
    expect(addMonths('2024-01-31', 1, 31)).toBe('2024-02-29');
    expect(addMonths('2026-11-15', 2)).toBe('2027-01-15');
  });

  it('starts weeks on Monday', () => {
    expect(weekStartKey('2026-12-15')).toBe('2026-12-14'); // Tuesday → Monday
    expect(weekStartKey('2026-12-14')).toBe('2026-12-14');
    expect(weekStartKey('2026-12-20')).toBe('2026-12-14'); // Sunday
  });

  it('resolves presets as half-open Bangkok-day ranges', () => {
    const now = new Date('2026-03-15T03:00:00Z');
    const m = resolveRange('thisMonth', now, TZ);
    expect(m.fromKey).toBe('2026-03-01');
    expect(m.start?.toISOString()).toBe('2026-02-28T17:00:00.000Z');
    expect(m.end.toISOString()).toBe('2026-03-15T17:00:00.000Z');
    const lm = resolveRange('lastMonth', now, TZ);
    expect([lm.fromKey, lm.toKey]).toEqual(['2026-02-01', '2026-02-28']);
    const q = resolveRange('last3Months', now, TZ);
    expect(q.fromKey).toBe('2026-01-01');
    expect(resolveRange('all', now, TZ).start).toBeNull();
    const c = resolveRange('custom', now, TZ, { from: '2026-02-10', to: '2026-02-01' });
    expect([c.fromKey, c.toKey]).toEqual(['2026-02-01', '2026-02-10']);
  });

  it('includes boundaries correctly across a month edge', () => {
    const r = resolveRange('custom', new Date(), TZ, { from: '2026-03-01', to: '2026-03-31' });
    expect(inRange('2026-02-28T17:00:00.000Z', r)).toBe(true); // 1 Mar 00:00 BKK
    expect(inRange('2026-02-28T16:59:59.999Z', r)).toBe(false); // 28 Feb 23:59 BKK
    expect(inRange('2026-03-31T16:59:59.999Z', r)).toBe(true); // 31 Mar 23:59 BKK
    expect(inRange('2026-03-31T17:00:00.000Z', r)).toBe(false); // 1 Apr 00:00 BKK
  });

  it('computes comparable previous periods', () => {
    const now = new Date('2026-03-15T03:00:00Z');
    const p = previousRange(resolveRange('thisMonth', now, TZ), TZ)!;
    expect([p.fromKey, p.toKey]).toEqual(['2026-02-01', '2026-02-15']);
    const p2 = previousRange(resolveRange('lastMonth', now, TZ), TZ)!;
    expect([p2.fromKey, p2.toKey]).toEqual(['2026-01-01', '2026-01-31']);
    const p3 = previousRange(resolveRange('custom', now, TZ, { from: '2026-03-05', to: '2026-03-11' }), TZ)!;
    expect([p3.fromKey, p3.toKey]).toEqual(['2026-02-26', '2026-03-04']);
    expect(previousRange(resolveRange('all', now, TZ), TZ)).toBeNull();
  });
});
