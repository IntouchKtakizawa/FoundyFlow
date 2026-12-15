/**
 * Recurring schedules. Occurrences are calendar dates; a transaction is only
 * created when the user confirms an occurrence (never automatically).
 */
import type { Recurring, Transaction } from '../types/schemas';
import { addDays, addMonths, dayKey, diffDays, parseDayKey } from '../lib/dates';
import { roundMinor } from '../lib/money';
import { normaliseMerchant } from './analytics';

const MAX_OCCURRENCES = 2000;

/** Occurrence n (0-based) of the schedule. */
function occurrence(rec: Recurring, n: number): string {
  const anchor = parseDayKey(rec.startDate).day;
  switch (rec.frequency) {
    case 'weekly':
      return addDays(rec.startDate, 7 * n);
    case 'monthly':
      return addMonths(rec.startDate, n, anchor);
    case 'quarterly':
      return addMonths(rec.startDate, 3 * n, anchor);
    case 'annually':
      return addMonths(rec.startDate, 12 * n, anchor);
    case 'custom':
      return addDays(rec.startDate, (rec.intervalDays ?? 30) * n);
  }
}

/** All occurrence dates within [fromKey, toKey], respecting start and end dates. */
export function occurrencesBetween(rec: Recurring, fromKey: string, toKey: string): string[] {
  const out: string[] = [];
  const last = rec.endDate && rec.endDate < toKey ? rec.endDate : toKey;
  // Jump close to fromKey for long-running schedules.
  let n = 0;
  if (fromKey > rec.startDate) {
    const approxDays = diffDays(rec.startDate, fromKey);
    const period =
      rec.frequency === 'weekly' ? 7 : rec.frequency === 'monthly' ? 31 : rec.frequency === 'quarterly' ? 92 : rec.frequency === 'annually' ? 366 : (rec.intervalDays ?? 30);
    n = Math.max(0, Math.floor(approxDays / period) - 1);
  }
  for (let i = 0; i < MAX_OCCURRENCES; i++, n++) {
    const d = occurrence(rec, n);
    if (d > last) break;
    if (d >= fromKey) out.push(d);
  }
  return out;
}

/** Average monthly amount of a schedule (minor units, rounded). */
export function monthlyEquivalent(rec: Pick<Recurring, 'frequency' | 'amountMinor' | 'intervalDays'>): number {
  switch (rec.frequency) {
    case 'weekly':
      return roundMinor((rec.amountMinor * 52) / 12);
    case 'monthly':
      return rec.amountMinor;
    case 'quarterly':
      return roundMinor(rec.amountMinor / 3);
    case 'annually':
      return roundMinor(rec.amountMinor / 12);
    case 'custom':
      return roundMinor((rec.amountMinor * 365.25) / 12 / (rec.intervalDays ?? 30));
  }
}

export function annualEquivalent(rec: Pick<Recurring, 'frequency' | 'amountMinor' | 'intervalDays'>): number {
  switch (rec.frequency) {
    case 'weekly':
      return rec.amountMinor * 52;
    case 'monthly':
      return rec.amountMinor * 12;
    case 'quarterly':
      return rec.amountMinor * 4;
    case 'annually':
      return rec.amountMinor;
    case 'custom':
      return roundMinor((rec.amountMinor * 365.25) / (rec.intervalDays ?? 30));
  }
}

export const MATCH_WINDOW_DAYS = 5;

/**
 * A transaction that settles an occurrence: explicitly linked, or an unlinked
 * transaction on the same account and direction, within ±5 days, amount within
 * 10%, and the same merchant (or category when no merchant is set).
 */
export function findOccurrenceMatch(
  rec: Recurring,
  date: string,
  txs: readonly Transaction[],
  timeZone: string,
): Transaction | undefined {
  const linked = txs.find((t) => t.recurringId === rec.id && t.recurringDate === date);
  if (linked) return linked;
  const merchant = normaliseMerchant(rec.merchant);
  return txs.find((t) => {
    if (t.recurringId) return false;
    if (t.type !== rec.kind || t.accountId !== rec.accountId) return false;
    if (Math.abs(diffDays(date, dayKey(t.occurredAt, timeZone))) > MATCH_WINDOW_DAYS) return false;
    if (Math.abs(t.amountMinor - rec.amountMinor) > rec.amountMinor * 0.1) return false;
    if (merchant) return normaliseMerchant(t.merchant) === merchant;
    return !!rec.categoryId && t.categoryId === rec.categoryId;
  });
}

export type OccurrenceState = 'paid' | 'skipped' | 'due' | 'overdue' | 'upcoming';

export interface Occurrence {
  recurring: Recurring;
  date: string;
  state: OccurrenceState;
  transaction?: Transaction;
}

export function occurrenceState(rec: Recurring, date: string, txs: readonly Transaction[], todayKey: string, timeZone: string): Occurrence {
  if (rec.skippedDates.includes(date)) return { recurring: rec, date, state: 'skipped' };
  const match = findOccurrenceMatch(rec, date, txs, timeZone);
  if (match) return { recurring: rec, date, state: 'paid', transaction: match };
  if (date === todayKey) return { recurring: rec, date, state: 'due' };
  return { recurring: rec, date, state: date < todayKey ? 'overdue' : 'upcoming' };
}

/** Next occurrence that still needs attention (overdue within lookback, due, or upcoming). */
export function nextDue(rec: Recurring, txs: readonly Transaction[], todayKey: string, timeZone: string, lookbackDays = 60): Occurrence | null {
  if (!rec.active) return null;
  const from = addDays(todayKey, -lookbackDays);
  const start = from > rec.startDate ? from : rec.startDate;
  for (const d of occurrencesBetween(rec, start, addDays(todayKey, 800))) {
    const o = occurrenceState(rec, d, txs, todayKey, timeZone);
    if (o.state !== 'paid' && o.state !== 'skipped') return o;
  }
  return null;
}

/** Occurrences needing attention up to `horizonDays` ahead, sorted by date. */
export function upcomingOccurrences(
  recurring: readonly Recurring[],
  txs: readonly Transaction[],
  todayKey: string,
  timeZone: string,
  horizonDays = 30,
  lookbackDays = 60,
): Occurrence[] {
  const out: Occurrence[] = [];
  const to = addDays(todayKey, horizonDays);
  for (const rec of recurring) {
    if (!rec.active) continue;
    const from = addDays(todayKey, -lookbackDays);
    for (const d of occurrencesBetween(rec, from > rec.startDate ? from : rec.startDate, to)) {
      const o = occurrenceState(rec, d, txs, todayKey, timeZone);
      if (o.state === 'due' || o.state === 'overdue' || o.state === 'upcoming') out.push(o);
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function recurringTotals(recurring: readonly Recurring[], currencyOf: (accountId: string) => string | undefined, currency: string) {
  let monthlyExpense = 0;
  let monthlyIncome = 0;
  let annualExpense = 0;
  for (const r of recurring) {
    if (!r.active || currencyOf(r.accountId) !== currency) continue;
    if (r.kind === 'expense') {
      monthlyExpense += monthlyEquivalent(r);
      annualExpense += annualEquivalent(r);
    } else monthlyIncome += monthlyEquivalent(r);
  }
  return { monthlyExpense, monthlyIncome, annualExpense };
}
