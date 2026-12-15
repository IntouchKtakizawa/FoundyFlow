/**
 * Money helpers. All arithmetic happens on integer minor units; strings are
 * parsed digit-by-digit so no floating-point value ever represents money.
 */
import { MAX_MINOR } from '../types/schemas';

const exponentCache = new Map<string, number>();

/** Number of minor-unit digits for an ISO 4217 currency (THB → 2, JPY → 0). */
export function currencyExponent(currency: string): number {
  const cached = exponentCache.get(currency);
  if (cached !== undefined) return cached;
  let exp: number;
  try {
    exp = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    exp = 2;
  }
  exponentCache.set(currency, exp);
  return exp;
}

export type ParseResult = { ok: true; minor: number } | { ok: false; error: string };

/**
 * Parse user input such as "1,234.50", "฿99", "-12.5" into minor units.
 * Rejects more fraction digits than the currency allows rather than rounding.
 */
export function parseMoney(input: string, currency: string, opts: { allowNegative?: boolean } = {}): ParseResult {
  const exp = currencyExponent(currency);
  const cleaned = input.trim().replace(/[\s,฿$€£¥]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return { ok: false, error: 'Enter an amount' };
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(cleaned);
  if (!m) return { ok: false, error: 'Use digits only, e.g. 1250.75' };
  const [, sign = '', whole = '', frac = ''] = m;
  if (whole === '' && frac === '') return { ok: false, error: 'Enter an amount' };
  if (frac.length > exp) {
    return { ok: false, error: exp === 0 ? `${currency} has no decimal places` : `Use at most ${exp} decimal places` };
  }
  if (whole.replace(/^0+/, '').length > 15) return { ok: false, error: 'Amount is too large' };
  const minor = Number(whole || '0') * 10 ** exp + Number((frac || '').padEnd(exp, '0') || '0');
  if (!Number.isSafeInteger(minor) || minor > MAX_MINOR) return { ok: false, error: 'Amount is too large' };
  const signed = sign === '-' ? -minor : minor;
  if (signed < 0 && !opts.allowNegative) return { ok: false, error: 'Amount must be positive' };
  return { ok: true, minor: signed === 0 ? 0 : signed };
}

/** Minor units → plain decimal string without grouping ("1234.50"), for inputs and CSV. */
export function minorToDecimalString(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const neg = minor < 0;
  const abs = Math.abs(minor);
  if (exp === 0) return `${neg ? '-' : ''}${abs}`;
  const s = String(abs).padStart(exp + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, -exp)}.${s.slice(-exp)}`;
}

const fmtCache = new Map<string, Intl.NumberFormat>();
function formatter(locale: string, currency: string, compact: boolean, sign: boolean): Intl.NumberFormat {
  const key = `${locale}|${currency}|${compact}|${sign}`;
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : undefined,
      signDisplay: sign ? 'exceptZero' : 'auto',
    });
    fmtCache.set(key, f);
  }
  return f;
}

/**
 * Format minor units for display. Uses the decimal string to build the value so
 * formatting is exact for every amount within the safe-integer range.
 */
export function formatMoney(
  minor: number,
  currency: string,
  locale = 'en-US',
  opts: { compact?: boolean; sign?: boolean } = {},
): string {
  const decimal = minorToDecimalString(minor, currency);
  // Intl accepts decimal strings (ES2023 Intl.NumberFormat v3) which avoids float rounding.
  return formatter(locale, currency, !!opts.compact, !!opts.sign).format(decimal as unknown as number);
}

/** Sum integer amounts, throwing if the total leaves the safe-integer range. */
export function sumMinor(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) {
    total += v;
    if (!Number.isSafeInteger(total)) throw new RangeError('Monetary total exceeds safe integer range');
  }
  return total;
}

/** Integer percentage helper (0–∞), rounded half up. Returns null when the base is 0. */
export function percentOf(part: number, whole: number): number | null {
  if (whole === 0) return null;
  return Math.round((part / whole) * 1000) / 10;
}

/** Round a fractional minor value to an integer, half away from zero. */
export function roundMinor(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}
