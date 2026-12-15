/**
 * Cross-device synchronisation against the Auth + Firestore emulators.
 * Two independent Firebase app instances ("phone" and "computer") sign in as the
 * same Google identity and run the real CloudStore + LedgerService.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initializeApp, deleteApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { connectFirestoreEmulator, disableNetwork, enableNetwork, initializeFirestore, memoryLocalCache, type Firestore } from 'firebase/firestore';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { CloudStore } from '../../src/db/firestore';
import { LedgerService } from '../../src/services/ledgerService';

const PROJECT = 'demo-foundyledger';
let env: RulesTestEnvironment;
const apps: FirebaseApp[] = [];
const stores: CloudStore[] = [];

async function device(name: string, googleSub: string): Promise<{ store: CloudStore; db: Firestore; svc: LedgerService }> {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: `demo-${name}`, authDomain: 'localhost' }, name);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: googleSub, email: `${googleSub}@example.com` })));
  const db = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const store = new CloudStore(db, cred.user.uid);
  stores.push(store);
  return { store, db, svc: new LedgerService(store) };
}

async function until(pred: () => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error('Timed out waiting for sync');
    await new Promise((r) => setTimeout(r, 50));
  }
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
  await env.clearFirestore();
});
afterAll(async () => {
  for (const s of stores) await s.dispose();
  for (const a of apps) await deleteApp(a);
  await env?.cleanup();
});

describe('cross-device sync', () => {
  it('a transaction recorded on the phone appears on the computer', async () => {
    const phone = await device('phone', 'google-user-1');
    const computer = await device('computer', 'google-user-1');
    expect(phone.store.uid).toBe(computer.store.uid);
    await until(() => phone.store.getSnapshot().ready);
    await phone.svc.ensureSeeded();
    const acct = await phone.svc.createAccount({ name: 'SCB', type: 'bank', currency: 'THB', openingBalanceMinor: 100_000, openingDate: '2026-01-01T00:00:00.000Z' });
    const t = await phone.svc.createTransaction({ type: 'expense', amountMinor: 8_500, accountId: acct.id, merchant: 'Sukiya', occurredAt: '2026-03-01T05:00:00.000Z' });

    await until(() => computer.store.getSnapshot().transactions.some((x) => x.id === t.id));
    const seen = computer.store.getSnapshot().transactions.find((x) => x.id === t.id)!;
    expect(seen).toMatchObject({ amountMinor: 8_500, merchant: 'Sukiya', accountId: acct.id });
    await until(() => phone.store.getSyncState().status === 'synced');
  });

  it('another Google account cannot see the data', async () => {
    const other = await device('other', 'google-user-2');
    await until(() => other.store.getSnapshot().ready);
    expect(other.store.getSnapshot().transactions).toHaveLength(0);
  });

  it('a stale offline edit is rejected and surfaced as a conflict, not silently applied', async () => {
    const a = await device('phone-2', 'google-user-3');
    const b = await device('computer-2', 'google-user-3');
    await until(() => a.store.getSnapshot().ready && b.store.getSnapshot().ready);
    const acct = await a.svc.createAccount({ name: 'Cash', type: 'cash', currency: 'THB', openingBalanceMinor: 0, openingDate: '2026-01-01T00:00:00.000Z' });
    const t = await a.svc.createTransaction({ type: 'expense', amountMinor: 1_000, accountId: acct.id, occurredAt: '2026-03-01T05:00:00.000Z' });
    await until(() => b.store.getSnapshot().transactions.some((x) => x.id === t.id));

    await disableNetwork(b.db);
    const bCopy = b.store.getSnapshot().transactions.find((x) => x.id === t.id)!;
    await a.svc.updateTransaction(t, { amountMinor: 2_000 }); // reaches the server: rev 2
    await until(() => a.store.getSyncState().status === 'synced');
    await b.svc.updateTransaction(bCopy, { amountMinor: 3_000 }); // offline, based on rev 1
    await enableNetwork(b.db);

    await until(() => b.store.getSyncState().conflicts.length === 1);
    await until(() => b.store.getSnapshot().transactions.find((x) => x.id === t.id)?.amountMinor === 2_000);
    expect(a.store.getSnapshot().transactions.find((x) => x.id === t.id)?.amountMinor).toBe(2_000);
  });

  it('retried writes with the same id never duplicate records', async () => {
    const a = await device('phone-3', 'google-user-4');
    await until(() => a.store.getSnapshot().ready);
    const acct = await a.svc.createAccount({ name: 'Wallet', type: 'wallet', currency: 'THB', openingBalanceMinor: 0, openingDate: '2026-01-01T00:00:00.000Z' });
    const t = a.svc.buildTransaction({ type: 'income', amountMinor: 500, accountId: acct.id, occurredAt: '2026-03-01T05:00:00.000Z' });
    await a.svc.importTransactions([t], 'retry-test');
    await until(() => a.store.getSyncState().status === 'synced');
    await a.svc.importTransactions([t], 'retry-test').catch(() => undefined);
    await until(() => a.store.getSyncState().pendingWrites === 0);
    expect(a.store.getSnapshot().transactions.filter((x) => x.id === t.id)).toHaveLength(1);
  });
});
