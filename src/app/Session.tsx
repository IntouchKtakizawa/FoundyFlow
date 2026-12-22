/**
 * Chooses the single active data store:
 *   demo flag set           → LocalStore('demo')  (separate synthetic database)
 *   cloud configured        → sign-in required → CloudStore (Firestore)
 *   cloud not configured    → LocalStore('local') (this device only)
 */
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { LocalStore, DEMO_DB_NAME } from '../db/dexie';
import type { DataStore } from '../db/types';
import { LedgerService } from '../services/ledgerService';
import { cloudConfigured, describeAuthError, getFirebase, signOutAndClear, watchAuth } from '../lib/firebase';
import { type SessionUser, StoreContext, type StoreContextValue } from './StoreContext';
import { SignInScreen } from '../features/auth/SignInScreen';
import { FullScreenMessage } from '../components/FullScreenMessage';
import Dexie from 'dexie';

const MODE_KEY = 'foundyledger.mode';

type State =
  | { kind: 'loading'; message: string }
  | { kind: 'signedOut'; error: string | null }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; store: DataStore; user: SessionUser | null };

export function isDemoRequested(): boolean {
  try {
    return localStorage.getItem(MODE_KEY) === 'demo';
  } catch {
    return false;
  }
}

export function startDemo() {
  localStorage.setItem(MODE_KEY, 'demo');
  window.location.reload();
}

export function Session({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ kind: 'loading', message: 'Opening your ledger…' });

  useEffect(() => {
    let store: DataStore | null = null;
    let cancelled = false;
    if (isDemoRequested()) {
      store = new LocalStore('demo');
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the store is an external resource owned by this effect (disposed in cleanup)
      setState({ kind: 'ready', store, user: null });
      return () => void store?.dispose();
    }
    if (!cloudConfigured) {
      store = new LocalStore('local');
      setState({ kind: 'ready', store, user: null });
      return () => void store?.dispose();
    }
    setState({ kind: 'loading', message: 'Checking your sign-in…' });
    let latest = 0;
    const unsub = watchAuth(
      async (user) => {
        // Auth can fire again while this callback is still loading; only the newest one may open a store.
        const turn = ++latest;
        const previous = store;
        store = null;
        await previous?.dispose();
        if (turn !== latest) return;
        if (!user) {
          if (!cancelled) setState({ kind: 'signedOut', error: null });
          return;
        }
        try {
          const [{ db }, { CloudStore }] = await Promise.all([getFirebase(), import('../db/firestore')]);
          if (cancelled || turn !== latest) return;
          store = new CloudStore(db, user.uid);
          setState({
            kind: 'ready',
            store,
            user: { uid: user.uid, name: user.displayName ?? user.email ?? 'Signed in', email: user.email, photoURL: user.photoURL },
          });
        } catch (e) {
          if (!cancelled) setState({ kind: 'error', message: e instanceof Error ? e.message : 'Could not open the cloud ledger.' });
        }
      },
      (e) => !cancelled && setState({ kind: 'signedOut', error: describeAuthError(e) }),
    );
    return () => {
      cancelled = true;
      unsub();
      void store?.dispose();
    };
  }, []);

  const exitDemo = useCallback(async () => {
    if (state.kind === 'ready' && state.store instanceof LocalStore && state.store.mode === 'demo') await state.store.destroy();
    else await Dexie.delete(DEMO_DB_NAME);
    localStorage.removeItem(MODE_KEY);
    sessionStorage.clear();
    window.location.reload();
  }, [state]);

  const ctx = useMemo<StoreContextValue | null>(() => {
    if (state.kind !== 'ready') return null;
    return {
      store: state.store,
      service: new LedgerService(state.store),
      mode: state.store.mode,
      user: state.user,
      exitDemo,
      signOut: signOutAndClear,
    };
  }, [state, exitDemo]);

  if (state.kind === 'loading') return <FullScreenMessage busy title={state.message} />;
  if (state.kind === 'error')
    return (
      <FullScreenMessage title="Something went wrong" action={{ label: 'Reload', run: () => window.location.reload() }}>
        {state.message}
      </FullScreenMessage>
    );
  if (state.kind === 'signedOut') return <SignInScreen initialError={state.error} onDemo={startDemo} />;
  return <StoreContext.Provider value={ctx}>{children}</StoreContext.Provider>;
}
