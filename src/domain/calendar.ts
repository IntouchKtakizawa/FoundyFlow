/**
 * Month calendar for the Overview. Pure: day totals come from the same
 * `flowTransactions` / `summariseFlows` rules as every other figure, so a
 * calendar cell always reconciles with the stat cards.
 *
 * Days are calendar days in the user's time zone. Weeks start on Monday,
 * matching `weekStartKey`.
 */
import type { Account, Transaction } from '../types/schemas';
import { addDays, dayKey, daysInMonth, parseDayKey, startOfDayKey, weekStartKey, zonedParts, zonedToUtc } from '../lib/dates';
import { type FlowSummary, flowTransactions, summariseFlows } from './analytics';

export interface CalendarDay {
  /** YYYY-MM-DD in the user's time zone. */
  key: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  /** Income / spending in the display currency (transfers and adjustments excluded). */
  flows: FlowSummary;
  /** Every recorded transaction that day, any type or currency. */
  count: number;
}

const EMPTY: FlowSummary = { incomeMinor: 0, expenseMinor: 0, refundMinor: 0, netSpendingMinor: 0, netCashFlowMinor: 0, count: 0 };

const pad = (n: number) => String(n).padStart(2, '0');

/** First and last day keys of a YYYY-MM month. */
export function monthBounds(month: string): { first: string; last: string } {
  const { year, month: m } = parseDayKey(`${month}-01`);
  return { first: `${year}-${pad(m)}-01`, last: `${year}-${pad(m)}-${pad(daysInMonth(year, m))}` };
}

/** Shift a YYYY-MM month key by whole months. */
export function shiftMonth(month: string, delta: number): string {
  const { year, month: m } = parseDayKey(`${month}-01`);
  const total = year * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

/** Transactions recorded on one calendar day in the zone, newest first. */
export function transactionsOnDay(txs: readonly Transaction[], key: string, timeZone: string): Transaction[] {
  const start = startOfDayKey(key, timeZone).getTime();
  const end = startOfDayKey(addDays(key, 1), timeZone).getTime();
  return txs
    .filter((t) => {
      const ms = Date.parse(t.occurredAt);
      return ms >= start && ms < end;
    })
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt));
}

/** Income / spending summary for a single day in the display currency. */
export function daySummary(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  key: string,
  currency: string,
  timeZone: string,
): FlowSummary {
  const range = { start: startOfDayKey(key, timeZone), end: startOfDayKey(addDays(key, 1), timeZone), fromKey: key, toKey: key };
  return summariseFlows(flowTransactions(txs, accounts, { currency, range }));
}

/**
 * Whole weeks (Monday–Sunday) covering `month`, including the leading and
 * trailing days of neighbouring months so the grid is always rectangular.
 */
export function buildMonthCalendar(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  opts: { month: string; currency: string; timeZone: string; today: string },
): CalendarDay[][] {
  const { first, last } = monthBounds(opts.month);
  const gridStart = weekStartKey(first);
  const gridEnd = addDays(weekStartKey(last), 6);
  const range = {
    start: startOfDayKey(gridStart, opts.timeZone),
    end: startOfDayKey(addDays(gridEnd, 1), opts.timeZone),
    fromKey: gridStart,
    toKey: gridEnd,
  };

  // Bucket the flows (display currency only) and the raw counts by local day.
  const flowsByDay = new Map<string, Transaction[]>();
  for (const tx of flowTransactions(txs, accounts, { currency: opts.currency, range })) {
    const k = dayKey(tx.occurredAt, opts.timeZone);
    const list = flowsByDay.get(k);
    if (list) list.push(tx);
    else flowsByDay.set(k, [tx]);
  }
  const counts = new Map<string, number>();
  const startMs = range.start.getTime();
  const endMs = range.end.getTime();
  for (const tx of txs) {
    const ms = Date.parse(tx.occurredAt);
    if (ms < startMs || ms >= endMs) continue;
    const k = dayKey(tx.occurredAt, opts.timeZone);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  const month = opts.month;
  const weeks: CalendarDay[][] = [];
  for (let wk = gridStart; wk <= gridEnd; wk = addDays(wk, 7)) {
    const week: CalendarDay[] = [];
    for (let i = 0; i < 7; i++) {
      const key = addDays(wk, i);
      const list = flowsByDay.get(key);
      week.push({
        key,
        day: parseDayKey(key).day,
        inMonth: key.slice(0, 7) === month,
        isToday: key === opts.today,
        flows: list ? summariseFlows(list) : EMPTY,
        count: counts.get(key) ?? 0,
      });
    }
    weeks.push(week);
  }
  return weeks;
}

/** Month totals (display currency) for the calendar header. */
export function monthSummary(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  month: string,
  currency: string,
  timeZone: string,
): FlowSummary {
  const { first, last } = monthBounds(month);
  const range = { start: startOfDayKey(first, timeZone), end: startOfDayKey(addDays(last, 1), timeZone), fromKey: first, toKey: last };
  return summariseFlows(flowTransactions(txs, accounts, { currency, range }));
}

/**
 * Default instant for a new transaction recorded against a calendar day: the
 * current wall-clock time when the day is today, otherwise midday. Built from
 * zoned parts so the day never shifts across a time-zone boundary.
 */
export function defaultInstantOnDay(key: string, timeZone: string, now: Date = new Date()): string {
  const { year, month, day } = parseDayKey(key);
  const p = zonedParts(now, timeZone);
  const isToday = dayKey(now, timeZone) === key;
  return zonedToUtc(year, month, day, isToday ? p.hour : 12, isToday ? p.minute : 0, 0, timeZone).toISOString();
}

export type HeatLevel = 0 | 1 | 2 | 3 | 4;

/**
 * Spending intensity per in-month day, 0 (none) to 4. Ranked against the other
 * spending days of the same month, so one rent day does not flatten the rest.
 */
export function spendingHeat(days: readonly CalendarDay[]): Map<string, HeatLevel> {
  const spent = days.filter((d) => d.inMonth && d.flows.netSpendingMinor > 0);
  const sorted = spent.map((d) => d.flows.netSpendingMinor).sort((a, b) => a - b);
  return new Map(
    spent.map((d) => {
      const rank = sorted.lastIndexOf(d.flows.netSpendingMinor) + 1;
      return [d.key, Math.ceil((rank / sorted.length) * 4) as HeatLevel];
    }),
  );
}

// ------------------------------------------------------------- Labels
const WEEKDAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthTitle(month: string): string {
  const { year, month: m } = parseDayKey(`${month}-01`);
  return `${MONTHS[m - 1]} ${year}`;
}

export function longDayLabel(key: string): string {
  const { year, month, day } = parseDayKey(key);
  const dow = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
  return `${WEEKDAYS_LONG[dow]}, ${day} ${MONTHS[month - 1]} ${year}`;
}

