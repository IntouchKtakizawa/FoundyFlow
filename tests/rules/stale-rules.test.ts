/**
 * The app can be deployed before the updated security rules. The ledger must still
 * open, export and delete when the newest collections are refused by the server.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore, memoryLocalCache } from 'firebase/firestore';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { CloudStore } from '../../src/db/firestore';
import { LedgerService } from '../../src/services/ledgerService';

const PROJECT = 'demo-foundyledger';
let env: RulesTestEnvironment;
let app: FirebaseApp;
let store: CloudStore;

const load = (rules: string) => initializeTestEnvironment({ projectId: PROJECT, firestore: { rules, host: '127.0.0.1', port: 8080 } });
const current = () => readFileSync('firestore.rules', 'utf8');

beforeAll(async () => {
  const old = current().replace(/match \/(goals|templates)\/\{docId\} \{[^}]*\}/g, '');
  expect(old).not.toContain('match /goals/');
  env = await load(old);
  await env.clearFirestore();
});
afterAll(async () => {
  await store?.dispose();
  if (app) await deleteApp(app);
  await (await load(current())).cleanup(); // put the real rules back for the other test files
  await env?.cleanup();
});

describe('rules older than the app', () => {
  it('still opens, exports and deletes the ledger', async () => {
    app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', appId: 'demo-stale', authDomain: 'localhost' }, 'stale');
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    const cred = await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: 'stale-user', email: 'stale@example.com' })));
    const db = initializeFirestore(app, { localCache: memoryLocalCache(), ignoreUndefinedProperties: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    store = new CloudStore(db, cred.user.uid);
    const svc = new LedgerService(store);
    const end = Date.now() + 10_000;
    while (!(store.getSnapshot().ready && store.getSyncState().status === 'error') && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    expect(store.getSnapshot().ready).toBe(true);
    expect(store.getSyncState().lastError).toContain('Access denied');

    await svc.createAccount({ name: 'Cash', type: 'cash', currency: 'THB', openingBalanceMinor: 0, openingDate: '2026-01-01T00:00:00.000Z' });
    while (!store.getSnapshot().accounts.length && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
    expect((await store.exportAll()).accounts).toHaveLength(1);

    // A restore the server partly rejects must not delete anything.
    const account = { name: 'Bank', type: 'bank' as const, currency: 'THB', openingBalanceMinor: 0, openingDate: '2026-01-01T00:00:00.000Z' };
    const backup = await store.exportAll(true);
    const t = '2026-01-01T00:00:00.000Z';
    backup.goals.push({ id: 'g1', name: 'Trip', currency: 'THB', targetMinor: 100, savedMinor: 0, archived: false, createdAt: t, updatedAt: t, rev: 1 });
    await svc.createAccount(account);
    await expect(svc.restoreBackup(backup)).rejects.toThrow('Nothing was deleted');
    expect((await store.exportAll(true)).accounts).toHaveLength(2);
    await svc.resetAll();
    expect((await store.exportAll()).accounts).toHaveLength(0);
  });
});
