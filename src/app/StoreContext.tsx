/**
 * App-wide access to the active DataStore, the LedgerService and derived data.
 * Components read through these hooks only; they never touch Dexie or Firebase.
 */
import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import type { DataStore, LedgerSnapshot, StoreMode, SyncState } from '../db/types';
import { LedgerService } from '../services/ledgerService';
import type { Account, Category, Settings } from '../types/schemas';
import { balancesByAccount } from '../domain/ledger';
import { defaultSettings } from '../domain/defaults';

export interface SessionUser {
  uid: string;
  name: string;
  email: string | null;
  photoURL: string | null;
}

export interface StoreContextValue {
  store: DataStore;
  service: LedgerService;
  mode: StoreMode;
  user: SessionUser | null;
  /** Leave demo mode (deletes the demo database). */
  exitDemo: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const StoreContext = createContext<StoreContextValue | null>(null);

export function useStoreContext(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStoreContext must be used inside StoreContext');
  return ctx;
}

export function useService(): LedgerService {
  return useStoreContext().service;
}

export function useLedger(): LedgerSnapshot {
  const { store } = useStoreContext();
  return useSyncExternalStore(
    (l) => store.subscribe(l),
    () => store.getSnapshot(),
  );
}

export function useSync(): SyncState {
  const { store } = useStoreContext();
  return useSyncExternalStore(
    (l) => store.subscribeSync(l),
    () => store.getSyncState(),
  );
}

const FALLBACK_SETTINGS = defaultSettings('2026-01-01T00:00:00.000Z');

export function useSettings(): Settings {
  return useLedger().settings ?? FALLBACK_SETTINGS;
}

export interface Derived {
  accountsById: Map<string, Account>;
  categoriesById: Map<string, Category>;
  activeAccounts: Account[];
  balances: Map<string, number>;
}

export function useDerived(): Derived {
  const snap = useLedger();
  return useMemo(() => {
    const accountsById = new Map(snap.accounts.map((a) => [a.id, a]));
    const categoriesById = new Map(snap.categories.map((c) => [c.id, c]));
    const activeAccounts = snap.accounts.filter((a) => !a.archived).sort((a, b) => a.name.localeCompare(b.name));
    return { accountsById, categoriesById, activeAccounts, balances: balancesByAccount(snap.accounts, snap.transactions) };
  }, [snap.accounts, snap.categories, snap.transactions]);
}
