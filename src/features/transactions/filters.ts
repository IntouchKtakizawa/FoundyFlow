/**
 * Transaction filtering, URL state and day grouping. Pure functions.
 *
 * Deep-link params (comma separated where plural): `type`, `category`
 * (ids or `__none__`), `account`, `tag`, `currency`, `from` / `to` (YYYY-MM-DD, override
 * the header date range on this page only), `ids` and `counted=1` (only entries the charts count,
 * i.e. none dated before their account's opening date).
 */
import { addDays, dayKey, inRange, startOfDayKey, type DateRange } from '../../lib/dates';
import { parseMoney } from '../../lib/money';
import { refundCategory } from '../../domain/analytics';
import { appliesTo } from '../../domain/ledger';
import type { Transaction } from '../../types/schemas';

export const UNCATEGORISED = '__none__';
export type ListParam = 'type' | 'category' | 'account' | 'tag' | 'currency';

export interface Filters {
  q: string;
  types: string[];
  categories: string[];
  accounts: string[];
  tags: string[];
  currencies: string[];
  min: string;
  max: string;
  from: string;
  to: string;
  ids: string[] | null;
  counted: boolean;
}

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);

export function validDayKey(v: string | null): string {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  try {
    return addDays(v, 0) === v ? v : '';
  } catch {
    return '';
  }
}

export function readFilters(params: URLSearchParams, local: { q: string; min: string; max: string }): Filters {
  const ids = list(params.get('ids'));
  return {
    ...local,
    types: list(params.get('type')),
    categories: list(params.get('category')),
    accounts: list(params.get('account')),
    tags: list(params.get('tag')),
    currencies: list(params.get('currency')),
    from: validDayKey(params.get('from')),
    to: validDayKey(params.get('to')),
    ids: ids.length ? ids : null,
    counted: params.get('counted') === '1',
  };
}

/** The page-local date override, or the header range when there is none. */
export function effectiveRange(f: Pick<Filters, 'from' | 'to'>, range: DateRange, timeZone: string): DateRange {
  if (!f.from && !f.to) return range;
  const [from, to] = f.from && f.to && f.from > f.to ? [f.to, f.from] : [f.from, f.to];
  return {
    start: from ? startOfDayKey(from, timeZone) : null,
    end: to ? startOfDayKey(addDays(to, 1), timeZone) : new Date(8640000000000000),
    fromKey: from || null,
    toKey: to || '9999-12-31',
  };
}

export function filterTransactions(
  txs: readonly Transaction[],
  f: Filters,
  opts: { range: DateRange; timeZone: string; currencyOf: (accountId: string) => string; openingDateOf?: (accountId: string) => string | undefined },
): Transaction[] {
  if (f.ids) {
    const ids = new Set(f.ids);
    return txs.filter((t) => ids.has(t.id));
  }
  const range = effectiveRange(f, opts.range, opts.timeZone);
  const needle = f.q.trim().toLowerCase();
  const tags = f.tags.map((t) => t.toLowerCase());
  const byId = new Map(txs.map((t) => [t.id, t]));
  return txs.filter((t) => {
    if (!inRange(t.occurredAt, range)) return false;
    if (f.counted) {
      const openingDate = opts.openingDateOf?.(t.accountId);
      if (openingDate && !appliesTo({ openingDate }, t)) return false;
    }
    if (f.types.length && !f.types.includes(t.type)) return false;
    if (f.accounts.length && !f.accounts.includes(t.accountId) && !(t.toAccountId && f.accounts.includes(t.toAccountId))) return false;
    if (f.currencies.length && !f.currencies.includes(opts.currencyOf(t.accountId))) return false;
    if (f.categories.length) {
      // A refund without its own category counts under the refunded expense's, as in analytics.
      const category = t.type === 'refund' ? refundCategory(t, byId) : t.categoryId;
      const uncategorised = !category && t.type !== 'transfer' && t.type !== 'adjustment';
      if (!(category ? f.categories.includes(category) : uncategorised && f.categories.includes(UNCATEGORISED))) return false;
    }
    if (tags.length && !t.tags.some((tag) => tags.includes(tag.toLowerCase()))) return false;
    if (f.min || f.max) {
      // Amounts are compared in each entry's own currency.
      const currency = opts.currencyOf(t.accountId);
      const abs = Math.abs(t.amountMinor);
      const min = f.min ? parseMoney(f.min, currency) : null;
      const max = f.max ? parseMoney(f.max, currency) : null;
      if (min?.ok && abs < min.minor) return false;
      if (max?.ok && abs > max.minor) return false;
    }
    if (needle) {
      const hay = `${t.merchant ?? ''} ${t.description ?? ''} ${t.notes ?? ''} ${t.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
}

export interface CurrencyTotal {
  currency: string;
  netMinor: number;
}

/** Net money in minus out per local day. Never summed across currencies; transfers and adjustments are excluded. */
export function dayTotals(txs: readonly Transaction[], timeZone: string, currencyOf: (accountId: string) => string): Map<string, CurrencyTotal[]> {
  const days = new Map<string, Map<string, number>>();
  for (const t of txs) {
    if (t.type === 'transfer' || t.type === 'adjustment') continue;
    const key = dayKey(t.occurredAt, timeZone);
    const day = days.get(key) ?? new Map<string, number>();
    const currency = currencyOf(t.accountId);
    day.set(currency, (day.get(currency) ?? 0) + (t.type === 'expense' ? -t.amountMinor : t.amountMinor));
    days.set(key, day);
  }
  return new Map([...days].map(([key, day]) => [key, [...day].map(([currency, netMinor]) => ({ currency, netMinor }))]));
}
