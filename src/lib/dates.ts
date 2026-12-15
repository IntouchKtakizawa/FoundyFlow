/**
 * Time-zone aware date helpers. Instants are stored as ISO strings (UTC);
 * calendar logic (days, months, ranges) is evaluated in the user's time zone,
 * Asia/Bangkok by default, using only Intl so no date library is required.
 */

export const DEFAULT_TZ = 'Asia/Bangkok';

const partsCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = partsCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsCache.set(timeZone, f);
  }
  return f;
}

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function zonedParts(instant: Date | string | number, timeZone = DEFAULT_TZ): ZonedParts {
  const d = instant instanceof Date ? instant : new Date(instant);
  const out: Record<string, number> = {};
  for (const p of partsFormatter(timeZone).formatToParts(d)) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return {
    year: out.year ?? 1970,
    month: out.month ?? 1,
    day: out.day ?? 1,
    hour: (out.hour ?? 0) % 24,
    minute: out.minute ?? 0,
    second: out.second ?? 0,
  };
}

/** Offset (ms) of the zone at the given instant: local wall time − UTC. */
function zoneOffset(utcMs: number, timeZone: string): number {
  const p = zonedParts(utcMs, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Convert a wall-clock time in `timeZone` to a UTC Date (handles DST by re-checking). */
export function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  timeZone = DEFAULT_TZ,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  let utc = guess - zoneOffset(guess, timeZone);
  const second2 = zoneOffset(utc, timeZone);
  utc = guess - second2;
  return new Date(utc);
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Calendar date key (YYYY-MM-DD) of an instant in the zone. */
export function dayKey(instant: Date | string | number, timeZone = DEFAULT_TZ): string {
  const p = zonedParts(instant, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Month key (YYYY-MM) of an instant in the zone. */
export function monthKey(instant: Date | string | number, timeZone = DEFAULT_TZ): string {
  const p = zonedParts(instant, timeZone);
  return `${p.year}-${pad(p.month)}`;
}

export function parseDayKey(key: string): { year: number; month: number; day: number } {
  const [y, m, d] = key.split('-').map(Number);
  return { year: y ?? 1970, month: m ?? 1, day: d ?? 1 };
}

/** Start of the given calendar day in the zone, as a UTC Date. */
export function startOfDayKey(key: string, timeZone = DEFAULT_TZ): Date {
  const { year, month, day } = parseDayKey(key);
  return zonedToUtc(year, month, day, 0, 0, 0, timeZone);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Add days to a YYYY-MM-DD key (pure calendar arithmetic). */
export function addDays(key: string, days: number): string {
  const { year, month, day } = parseDayKey(key);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/**
 * Add calendar months to a YYYY-MM-DD key, anchored to `anchorDay` so a schedule
 * starting on the 31st yields the last day of shorter months, then the 31st again.
 */
export function addMonths(key: string, months: number, anchorDay?: number): string {
  const { year, month, day } = parseDayKey(key);
  const total = year * 12 + (month - 1) + months;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const d = Math.min(anchorDay ?? day, daysInMonth(y, m));
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function diffDays(a: string, b: string): number {
  const pa = parseDayKey(a);
  const pb = parseDayKey(b);
  return Math.round((Date.UTC(pb.year, pb.month - 1, pb.day) - Date.UTC(pa.year, pa.month - 1, pa.day)) / 86_400_000);
}

/** Monday-based week start key for a day key. */
export function weekStartKey(key: string): string {
  const { year, month, day } = parseDayKey(key);
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0 = Sunday
  return addDays(key, -((dow + 6) % 7));
}

// ------------------------------------------------------------- Date ranges
export const RANGE_PRESETS = [
  'today',
  'thisWeek',
  'thisMonth',
  'lastMonth',
  'last3Months',
  'thisYear',
  'all',
  'custom',
] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const RANGE_LABELS: Record<RangePreset, string> = {
  today: 'Today',
  thisWeek: 'This week',
  thisMonth: 'This month',
  lastMonth: 'Last month',
  last3Months: 'Last three months',
  thisYear: 'This year',
  all: 'All time',
  custom: 'Custom range',
};

/** Half-open interval [start, end) as UTC instants. `start` null = beginning of time. */
export interface DateRange {
  start: Date | null;
  end: Date;
  /** Inclusive day keys for display. */
  fromKey: string | null;
  toKey: string;
}

export function resolveRange(
  preset: RangePreset,
  now: Date = new Date(),
  timeZone = DEFAULT_TZ,
  custom?: { from: string; to: string },
): DateRange {
  const today = dayKey(now, timeZone);
  const { year, month } = parseDayKey(today);
  const monthStart = `${year}-${pad(month)}-01`;
  const span = (fromKey: string | null, toKey: string): DateRange => ({
    start: fromKey ? startOfDayKey(fromKey, timeZone) : null,
    end: startOfDayKey(addDays(toKey, 1), timeZone),
    fromKey,
    toKey,
  });
  switch (preset) {
    case 'today':
      return span(today, today);
    case 'thisWeek':
      return span(weekStartKey(today), today);
    case 'thisMonth':
      return span(monthStart, today);
    case 'lastMonth': {
      const lmStart = addMonths(monthStart, -1);
      return span(lmStart, addDays(monthStart, -1));
    }
    case 'last3Months':
      return span(addMonths(monthStart, -2), today);
    case 'thisYear':
      return span(`${year}-01-01`, today);
    case 'all':
      return span(null, today);
    case 'custom': {
      const from = custom?.from ?? monthStart;
      const to = custom?.to ?? today;
      return from <= to ? span(from, to) : span(to, from);
    }
  }
}

/** The equally long range immediately before `range` (for period comparisons). */
export function previousRange(range: DateRange, timeZone = DEFAULT_TZ): DateRange | null {
  if (!range.fromKey) return null;
  const len = diffDays(range.fromKey, range.toKey) + 1;
  // Whole calendar months compare against the previous whole month(s).
  const from = parseDayKey(range.fromKey);
  const to = parseDayKey(range.toKey);
  if (from.day === 1) {
    const months = (to.year - from.year) * 12 + (to.month - from.month) + 1;
    const prevFrom = addMonths(range.fromKey, -months);
    const prevTo = addDays(range.fromKey, -1);
    // Month-to-date: compare with the same number of days in the previous period.
    const isPartial = to.day < daysInMonth(to.year, to.month);
    const prevToAdj = isPartial && months === 1 ? minKey(addMonths(range.toKey, -1), prevTo) : prevTo;
    return {
      start: startOfDayKey(prevFrom, timeZone),
      end: startOfDayKey(addDays(prevToAdj, 1), timeZone),
      fromKey: prevFrom,
      toKey: prevToAdj,
    };
  }
  const prevTo = addDays(range.fromKey, -1);
  const prevFrom = addDays(prevTo, -(len - 1));
  return {
    start: startOfDayKey(prevFrom, timeZone),
    end: startOfDayKey(addDays(prevTo, 1), timeZone),
    fromKey: prevFrom,
    toKey: prevTo,
  };
}

function minKey(a: string, b: string): string {
  return a < b ? a : b;
}

export function inRange(instant: string, range: DateRange): boolean {
  const t = Date.parse(instant);
  return (range.start === null || t >= range.start.getTime()) && t < range.end.getTime();
}

/** Enumerate day keys from `from` to `to` inclusive. */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}

export function eachMonth(fromKey: string, toKey: string): string[] {
  const out: string[] = [];
  let k = `${fromKey.slice(0, 7)}-01`;
  while (k.slice(0, 7) <= toKey.slice(0, 7)) {
    out.push(k.slice(0, 7));
    k = addMonths(k, 1, 1);
  }
  return out;
}

// --------------------------------------------------------------- Formatting
const dateFmtCache = new Map<string, Intl.DateTimeFormat>();
function cachedFmt(key: string, make: () => Intl.DateTimeFormat) {
  let f = dateFmtCache.get(key);
  if (!f) {
    f = make();
    dateFmtCache.set(key, f);
  }
  return f;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Format a day key using the user's chosen pattern. */
export function formatDayKey(key: string, pattern: string): string {
  const { year, month, day } = parseDayKey(key);
  switch (pattern) {
    case 'yyyy-MM-dd':
      return key;
    case 'dd/MM/yyyy':
      return `${pad(day)}/${pad(month)}/${year}`;
    case 'MM/dd/yyyy':
      return `${pad(month)}/${pad(day)}/${year}`;
    default:
      return `${day} ${MONTHS[month - 1]} ${year}`;
  }
}

export function formatDate(instant: string | Date, pattern: string, timeZone = DEFAULT_TZ): string {
  return formatDayKey(dayKey(instant, timeZone), pattern);
}

export function formatTime(instant: string | Date, locale = 'en-US', timeZone = DEFAULT_TZ): string {
  return cachedFmt(`t|${locale}|${timeZone}`, () =>
    new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit' }),
  ).format(typeof instant === 'string' ? new Date(instant) : instant);
}

export function formatDateTime(instant: string | Date, pattern: string, locale = 'en-US', timeZone = DEFAULT_TZ) {
  return `${formatDate(instant, pattern, timeZone)}, ${formatTime(instant, locale, timeZone)}`;
}

export function formatMonthKey(key: string): string {
  const [y, m] = key.split('-');
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

/** Value for <input type="datetime-local"> from an instant, in the zone. */
export function toLocalInputValue(instant: string | Date, timeZone = DEFAULT_TZ): string {
  const p = zonedParts(instant, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Parse an <input type="datetime-local"> value as wall time in the zone. */
export function fromLocalInputValue(value: string, timeZone = DEFAULT_TZ): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(value);
  if (!m) return null;
  const [, y, mo, d, h = '0', mi = '0'] = m;
  const date = zonedToUtc(Number(y), Number(mo), Number(d), Number(h), Number(mi), 0, timeZone);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function nowIso(): string {
  return new Date().toISOString();
}
