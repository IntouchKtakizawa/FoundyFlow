import { describe, expect, it } from 'vitest';
import { currencyExponent, formatMoney, minorToDecimalString, parseMoney, sumMinor } from '../../src/lib/money';

describe('money', () => {
  it('knows currency exponents', () => {
    expect(currencyExponent('THB')).toBe(2);
    expect(currencyExponent('JPY')).toBe(0);
  });

  it('parses decimal input exactly into minor units (no float error)', () => {
    expect(parseMoney('0.1', 'THB')).toEqual({ ok: true, minor: 10 });
    expect(parseMoney('0.29', 'THB')).toEqual({ ok: true, minor: 29 }); // 0.29*100 = 28.999… in floats
    expect(parseMoney('1,234.56', 'THB')).toEqual({ ok: true, minor: 123456 });
    expect(parseMoney('฿ 99', 'THB')).toEqual({ ok: true, minor: 9900 });
    expect(parseMoney('.5', 'THB')).toEqual({ ok: true, minor: 50 });
    expect(parseMoney('1500', 'JPY')).toEqual({ ok: true, minor: 1500 });
  });

  it('rejects invalid amounts', () => {
    expect(parseMoney('', 'THB').ok).toBe(false);
    expect(parseMoney('abc', 'THB').ok).toBe(false);
    expect(parseMoney('1.234', 'THB').ok).toBe(false);
    expect(parseMoney('1.5', 'JPY').ok).toBe(false);
    expect(parseMoney('-5', 'THB').ok).toBe(false);
    expect(parseMoney('1e5', 'THB').ok).toBe(false);
    expect(parseMoney('9999999999999999', 'THB').ok).toBe(false);
  });

  it('allows negatives only when asked', () => {
    expect(parseMoney('-12.50', 'THB', { allowNegative: true })).toEqual({ ok: true, minor: -1250 });
    expect(parseMoney('(12.50)', 'THB', { allowNegative: true })).toEqual({ ok: true, minor: -1250 });
  });

  it('round-trips large values', () => {
    const big = 999_999_999_999_99;
    expect(minorToDecimalString(big, 'THB')).toBe('999999999999.99');
    expect(parseMoney(minorToDecimalString(big, 'THB'), 'THB')).toEqual({ ok: true, minor: big });
    expect(minorToDecimalString(-5, 'THB')).toBe('-0.05');
  });

  it('formats with the currency symbol', () => {
    expect(formatMoney(123456, 'THB', 'en-US')).toBe('฿1,234.56');
    expect(formatMoney(-50, 'THB', 'en-US')).toBe('-฿0.50');
    expect(formatMoney(1500, 'JPY', 'en-US')).toBe('¥1,500');
  });

  it('guards against overflow when summing', () => {
    expect(sumMinor([10, 20, -5])).toBe(25);
    expect(() => sumMinor([Number.MAX_SAFE_INTEGER, 10])).toThrow(RangeError);
  });
});
