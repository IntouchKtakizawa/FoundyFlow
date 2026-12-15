/**
 * Cross-page state: the selected date range, the audit findings (computed once
 * and shared by the Overview, sidebar badge and Audit Centre), and the global
 * transaction editor (quick add from anywhere, keyboard shortcut N).
 */
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type DateRange, type RangePreset, previousRange, resolveRange } from '../lib/dates';
import { useLedger, useService, useSettings, useStoreContext } from './StoreContext';
import { type ReviewedFinding, isOutstanding, runAudit, withStates } from '../domain/audit';
import type { Transaction } from '../types/schemas';

// ------------------------------------------------------------------ Range
interface RangeState {
  preset: RangePreset;
  custom: { from: string; to: string };
  range: DateRange;
  previous: DateRange | null;
  setPreset: (p: RangePreset) => void;
  setCustom: (c: { from: string; to: string }) => void;
}
const RangeCtx = createContext<RangeState | null>(null);
const RANGE_KEY = 'foundyledger.range';

export function RangeProvider({ children }: { children: ReactNode }) {
  const { timeZone } = useSettings();
  const initial = (() => {
    try {
      const raw = sessionStorage.getItem(RANGE_KEY);
      if (raw) return JSON.parse(raw) as { preset: RangePreset; custom: { from: string; to: string } };
    } catch {
      /* ignore */
    }
    return null;
  })();
  const [preset, setPreset] = useState<RangePreset>(initial?.preset ?? 'thisMonth');
  const [custom, setCustom] = useState(initial?.custom ?? { from: '', to: '' });
  useEffect(() => {
    sessionStorage.setItem(RANGE_KEY, JSON.stringify({ preset, custom }));
  }, [preset, custom]);
  const value = useMemo(() => {
    const range = resolveRange(preset, new Date(), timeZone, custom.from && custom.to ? custom : undefined);
    return { preset, custom, range, previous: previousRange(range, timeZone), setPreset, setCustom };
  }, [preset, custom, timeZone]);
  return <RangeCtx.Provider value={value}>{children}</RangeCtx.Provider>;
}

export function useRange(): RangeState {
  const c = useContext(RangeCtx);
  if (!c) throw new Error('useRange outside RangeProvider');
  return c;
}

// ------------------------------------------------------------------ Audit
interface AuditState {
  findings: ReviewedFinding[];
  outstanding: ReviewedFinding[];
}
const AuditCtx = createContext<AuditState | null>(null);

export function AuditProvider({ children }: { children: ReactNode }) {
  const snap = useLedger();
  const settings = useSettings();
  const service = useService();
  const { mode } = useStoreContext();
  const dayStamp = new Date().toISOString().slice(0, 13); // recompute at least hourly
  const raw = useMemo(
    () =>
      snap.ready
        ? runAudit({
            accounts: snap.accounts,
            transactions: snap.transactions,
            categories: snap.categories,
            recurring: snap.recurring,
            reconciliations: snap.reconciliations,
            now: new Date(),
            timeZone: settings.timeZone,
          })
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snap.ready, snap.accounts, snap.transactions, snap.categories, snap.recurring, snap.reconciliations, settings.timeZone, dayStamp],
  );
  const findings = useMemo(() => withStates(raw, snap.findingStates), [raw, snap.findingStates]);
  // Persist first-detection dates for new findings (debounced to batch writes).
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!snap.ready || !snap.settings) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      service.recordDetections(raw, snap.findingStates).catch(() => undefined);
    }, mode === 'cloud' ? 2500 : 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [raw, snap.findingStates, snap.ready, snap.settings, service, mode]);
  const value = useMemo(() => ({ findings, outstanding: findings.filter(isOutstanding) }), [findings]);
  return <AuditCtx.Provider value={value}>{children}</AuditCtx.Provider>;
}

export function useAudit(): AuditState {
  const c = useContext(AuditCtx);
  if (!c) throw new Error('useAudit outside AuditProvider');
  return c;
}

// ------------------------------------------------------- Transaction editor
export interface EditorRequest {
  transaction?: Transaction;
  /** Prefill for a new transaction. */
  draft?: Partial<Transaction>;
}
interface EditorState {
  request: EditorRequest | null;
  open: (req?: EditorRequest) => void;
  close: () => void;
}
const EditorCtx = createContext<EditorState | null>(null);

export function EditorProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<EditorRequest | null>(null);
  const open = useCallback((req: EditorRequest = {}) => setRequest(req), []);
  const close = useCallback(() => setRequest(null), []);
  const value = useMemo(() => ({ request, open, close }), [request, open, close]);
  return <EditorCtx.Provider value={value}>{children}</EditorCtx.Provider>;
}

export function useEditor(): EditorState {
  const c = useContext(EditorCtx);
  if (!c) throw new Error('useEditor outside EditorProvider');
  return c;
}
