/**
 * Interactive month calendar at the top of the Overview. Each day shows the
 * income and spending recorded in the display currency, a marker for any
 * recorded transaction, today's date and the selected date. Selecting a day
 * opens the daily breakdown.
 */
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLedger, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Button, IconButton, cx } from '../../components/ui';
import { buildMonthCalendar, longDayLabel, monthSummary, monthTitle, shiftMonth, spendingHeat } from '../../domain/calendar';
import { addDays, dayKey, parseDayKey } from '../../lib/dates';
import { currencyExponent } from '../../lib/money';
import { DayOverlay } from './DayOverlay';

// Orange tints by spending level. Kept light enough that green and muted text stay AA.
const HEAT = ['', 'bg-orange/[0.07]', 'bg-orange/[0.13]', 'bg-orange/[0.2]', 'bg-orange/[0.28]'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function OverviewCalendar() {
  const snap = useLedger();
  const settings = useSettings();
  const fmt = useFormat();
  const tz = settings.timeZone;
  const cur = settings.currency;
  const today = dayKey(new Date(), tz);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);
  const [overlayDay, setOverlayDay] = useState<string | null>(null);
  const [focusDay, setFocusDay] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const weeks = useMemo(
    () => buildMonthCalendar(snap.transactions, snap.accounts, { month, currency: cur, timeZone: tz, today }),
    [snap.transactions, snap.accounts, month, cur, tz, today],
  );
  const heat = useMemo(() => spendingHeat(weeks.flat()), [weeks]);
  const totals = useMemo(() => monthSummary(snap.transactions, snap.accounts, month, cur, tz), [snap.transactions, snap.accounts, month, cur, tz]);

  // Compact numbers without the currency symbol keep cells readable on phones;
  // the full amount is in each cell's accessible name and in the daily overlay.
  const compact = useMemo(() => {
    const nf = new Intl.NumberFormat(fmt.locale, { notation: 'compact', maximumFractionDigits: 1 });
    const exp = currencyExponent(cur);
    return (minor: number) => nf.format(Math.abs(minor) / 10 ** exp);
  }, [fmt.locale, cur]);

  // Roving focus: arrow keys move between days, crossing into neighbouring months.
  useEffect(() => {
    if (!focusDay) return;
    const el = gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]`);
    if (el) {
      el.focus();
      setFocusDay(null);
    }
  }, [focusDay, weeks]);

  const selectDay = (key: string, open: boolean) => {
    setSelected(key);
    if (key.slice(0, 7) !== month) setMonth(key.slice(0, 7));
    if (open) setOverlayDay(key);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    let next: string | null = step ? addDays(selected, step) : null;
    if (e.key === 'Home') next = addDays(selected, -((new Date(`${selected}T00:00:00Z`).getUTCDay() + 6) % 7));
    if (e.key === 'End') next = addDays(selected, 6 - ((new Date(`${selected}T00:00:00Z`).getUTCDay() + 6) % 7));
    if (e.key === 'PageUp' || e.key === 'PageDown') {
      const target = shiftMonth(selected.slice(0, 7), e.key === 'PageUp' ? -1 : 1);
      const day = Math.min(parseDayKey(selected).day, 28);
      next = `${target}-${String(day).padStart(2, '0')}`;
    }
    if (!next) return;
    e.preventDefault();
    selectDay(next, false);
    setFocusDay(next);
  };

  const goMonth = (delta: number) => {
    const target = shiftMonth(month, delta);
    setMonth(target);
    setSelected(target === today.slice(0, 7) ? today : `${target}-01`);
  };

  const net = totals.netCashFlowMinor;
  return (
    <section aria-labelledby="ov-cal-title" className="card animate-enter" id="ov-calendar">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 id="ov-cal-title" className="text-lg font-semibold" aria-live="polite">
            {monthTitle(month)}
          </h2>
          <p className="tnum text-xs text-muted">
            <span className="whitespace-nowrap text-ok">In {fmt.money(totals.incomeMinor, cur)}</span>
            <span aria-hidden> · </span>
            <span className="whitespace-nowrap text-ink">Out {fmt.money(totals.netSpendingMinor, cur)}</span>
            <span aria-hidden> · </span>
            <span className={cx('whitespace-nowrap', net < 0 ? 'text-bad' : net > 0 ? 'text-ok' : '')}>Net {fmt.money(net, cur, { sign: true })}</span>
          </p>
        </div>
        <div className="flex items-center gap-1">
          <IconButton label="Previous month" onClick={() => goMonth(-1)}>
            <ChevronLeft className="size-4" />
          </IconButton>
          <Button
            size="sm"
            onClick={() => {
              setMonth(today.slice(0, 7));
              setSelected(today);
              setFocusDay(today);
            }}
            disabled={month === today.slice(0, 7) && selected === today}
          >
            Today
          </Button>
          <IconButton label="Next month" onClick={() => goMonth(1)}>
            <ChevronRight className="size-4" />
          </IconButton>
        </div>
      </header>

      <div className="p-2 sm:p-3">
        <div className="grid grid-cols-7 gap-1 pb-1" aria-hidden>
          {WEEKDAYS.map((d) => (
            <span key={d} className="label text-center !text-[0.625rem]">
              <span className="sm:hidden">{d.slice(0, 1)}</span>
              <span className="max-sm:hidden">{d}</span>
            </span>
          ))}
        </div>
        <p id="ov-cal-keys" className="sr-only">
          Arrow keys move between days, Home and End go to the start and end of the week, Page Up and Page Down change month, Enter opens the day.
        </p>
        <div ref={gridRef} role="group" aria-label={`Days of ${monthTitle(month)}`} aria-describedby="ov-cal-keys" className="grid grid-cols-7 gap-1" onKeyDown={onKeyDown}>
          {weeks.flat().map((d) => {
            const isSel = d.key === selected;
            const hasIn = d.flows.incomeMinor > 0;
            const hasOut = d.flows.netSpendingMinor !== 0;
            const parts = [
              longDayLabel(d.key),
              d.isToday ? 'today' : null,
              hasIn ? `income ${fmt.money(d.flows.incomeMinor, cur)}` : null,
              hasOut ? `expenses ${fmt.money(d.flows.netSpendingMinor, cur)}` : null,
              d.count ? `${d.count} transaction${d.count === 1 ? '' : 's'}` : 'no transactions',
            ].filter(Boolean);
            return (
              <button
                key={d.key}
                type="button"
                data-day={d.key}
                tabIndex={isSel ? 0 : -1}
                aria-label={parts.join(', ')}
                aria-current={d.isToday ? 'date' : undefined}
                aria-pressed={isSel}
                data-heat={heat.get(d.key) ?? 0}
                onClick={() => selectDay(d.key, true)}
                className={cx(
                  'cal-day group relative flex min-h-14 min-w-0 flex-col items-stretch rounded-[10px] border px-1 pb-1 pt-1 text-left transition-colors sm:min-h-[4.5rem] sm:px-1.5',
                  isSel ? 'border-orange-text ring-1 ring-orange-text' : 'border-transparent hover:border-rule-strong',
                  HEAT[heat.get(d.key) ?? 0],
                  !d.inMonth && 'opacity-45',
                )}
              >
                <span className="flex items-center justify-between gap-1">
                  <span
                    className={cx(
                      'tnum flex size-6 items-center justify-center rounded-full text-xs',
                      d.isToday ? 'bg-orange font-semibold text-[#201f22]' : isSel ? 'font-semibold text-ink' : 'text-ink',
                    )}
                  >
                    {d.day}
                  </span>
                  {d.count > 0 && (
                    <span className="flex items-center gap-0.5" aria-hidden>
                      {Array.from({ length: Math.min(d.count, 3) }, (_, i) => (
                        <span key={i} className="size-1 rounded-full bg-orange-text" />
                      ))}
                    </span>
                  )}
                </span>
                <span className="tnum mt-auto block min-w-0 space-y-px text-[0.625rem] leading-tight sm:text-[0.6875rem]" aria-hidden>
                  {hasIn && <span className="block truncate text-ok">+{compact(d.flows.incomeMinor)}</span>}
                  {hasOut && (
                    <span className="block truncate text-ink">
                      {d.flows.netSpendingMinor > 0 ? '−' : '+'}
                      {compact(d.flows.netSpendingMinor)}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[0.6875rem] text-muted">
          <span className="inline-flex items-center gap-1">
            <span className="size-1.5 rounded-full bg-orange-text" aria-hidden /> Recorded transactions
          </span>
          <span className="text-ok">+ Income</span>
          <span>− Expenses</span>
          <span>Amounts in {cur}</span>
          <span className="ml-auto inline-flex items-center gap-1">
            Spending: less
            {HEAT.slice(1).map((h) => (
              <span key={h} className={cx('size-3 rounded-[4px] border border-rule', h)} aria-hidden />
            ))}
            more
          </span>
        </p>
      </div>

      <DayOverlay day={overlayDay} onClose={() => setOverlayDay(null)} onNavigate={(k) => selectDay(k, true)} />
    </section>
  );
}
