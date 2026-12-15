import { useMemo } from 'react';
import { useSettings } from '../app/StoreContext';
import { formatMoney } from '../lib/money';
import { dayKey, formatDate, formatDateTime, formatDayKey, formatTime } from '../lib/dates';

/** Formatting bound to the user's locale, date format, time zone and display currency. */
export function useFormat() {
  const s = useSettings();
  return useMemo(
    () => ({
      currency: s.currency,
      timeZone: s.timeZone,
      locale: s.locale,
      money: (minor: number, currency = s.currency, opts?: { compact?: boolean; sign?: boolean }) =>
        formatMoney(minor, currency, s.locale, opts),
      date: (iso: string) => formatDate(iso, s.dateFormat, s.timeZone),
      dayKey: (k: string) => formatDayKey(k, s.dateFormat),
      time: (iso: string) => formatTime(iso, s.locale, s.timeZone),
      dateTime: (iso: string) => formatDateTime(iso, s.dateFormat, s.locale, s.timeZone),
      today: () => dayKey(new Date(), s.timeZone),
    }),
    [s.currency, s.timeZone, s.locale, s.dateFormat],
  );
}
