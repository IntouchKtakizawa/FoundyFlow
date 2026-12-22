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

async function until(pred: () => boolean, ms = Number(process.env.SYNC_WAIT_MS ?? 10_000)) {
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

  it('goals and templates sync both ways; a stale goal edit is a conflict that can be re-applied', async () => {
    const a = await device('phone-goals', 'google-user-5');
    const b = await device('computer-goals', 'google-user-5');
    await until(() => a.store.getSnapshot().ready && b.store.getSnapshot().ready);
    const goal = await a.svc.saveGoal({ name: 'Laptop', currency: 'THB', targetMinor: 45_000_00 });
    const tpl = await b.svc.saveTemplate({ name: 'BTS', type: 'expense', accountId: 'acc1', amountMinor: 47_00 });
    await until(() => b.store.getSnapshot().goals.some((g) => g.id === goal.id));
    await until(() => a.store.getSnapshot().templates.some((x) => x.id === tpl.id));

    await disableNetwork(b.db);
    await a.svc.contributeToGoal(goal, 1_000_00);
    await until(() => a.store.getSyncState().status === 'synced');
    await b.svc.contributeToGoal(goal, 500_00); // offline, based on rev 1
    await enableNetwork(b.db);
    await until(() => b.store.getSyncState().conflicts.length === 1);
    await until(() => b.store.getSnapshot().goals[0]?.savedMinor === 1_000_00);

    const conflict = b.store.getSyncState().conflicts[0]!;
    await b.svc.reapplyConflict(conflict, b.store.getSnapshot().goals[0]);
    await until(() => a.store.getSnapshot().goals[0]?.savedMinor === 500_00);
    expect(b.store.getSyncState().conflicts).toHaveLength(0);

    await b.svc.deleteTemplate(tpl);
    await until(() => a.store.getSnapshot().templates.length === 0);
  });

  it('restores a backup over newer cloud data without rejected writes, then deletes everything', async () => {
    const a = await device('phone-restore', 'google-user-6');
    await until(() => a.store.getSnapshot().ready);
    await a.svc.ensureSeeded();
    await until(() => !!a.store.getSnapshot().settings);
    const goal = await a.svc.saveGoal({ name: 'Trip', currency: 'THB', targetMinor: 100_00 });
    await until(() => a.store.getSyncState().status === 'synced');
    const backup = await a.store.exportAll();

    await until(() => a.store.getSnapshot().goals.length === 1);
    await a.svc.contributeToGoal(goal, 50_00); // stored rev is now ahead of the backup
    const extra = await a.svc.saveGoal({ name: 'Extra', currency: 'THB', targetMinor: 100_00 });
    await until(() => a.store.getSyncState().status === 'synced');
    await a.svc.restoreBackup(backup);
    await until(() => a.store.getSyncState().pendingWrites === 0 && a.store.getSnapshot().goals.length === 1);
    expect(a.store.getSyncState().conflicts).toEqual([]);
    expect(a.store.getSnapshot().goals[0]).toMatchObject({ id: goal.id, savedMinor: 0 });
    expect(a.store.getSnapshot().goals.some((g) => g.id === extra.id)).toBe(false);

    await a.svc.resetAll();
    const left = await a.store.exportAll();
    expect(Object.values(left).flat()).toHaveLength(0);
  });

  it('restores more than one batch while the audit pass is running', async () => {
    const a = await device('phone-large', 'google-user-7');
    await until(() => a.store.getSnapshot().ready);
    await a.svc.ensureSeeded();
    const acct = await a.svc.createAccount({ name: 'SCB', type: 'bank', currency: 'THB', openingBalanceMinor: 0, openingDate: '2026-01-01T00:00:00.000Z' });
    await until(() => !!a.store.getSnapshot().settings && a.store.getSyncState().status === 'synced');

    const backup = await a.store.exportAll(true);
    const one = a.svc.buildTransaction({ type: 'expense', amountMinor: 100, accountId: acct.id, occurredAt: '2026-03-01T05:00:00.000Z' });
    for (let i = 0; i < 500; i++) backup.transactions.push({ ...one, id: `bulk-${i}` });
    const t = '2026-03-01T05:00:00.000Z';
    const finding = { id: 'large-finding', type: 'missing-category' as const };
    backup.findingStates.push({ id: finding.id, findingType: finding.type, status: 'reviewed', detectedAt: t, createdAt: t, updatedAt: t, rev: 1 });
    const extra = await a.svc.saveGoal({ name: 'Leftover', currency: 'THB', targetMinor: 100 });
    await until(() => a.store.getSyncState().status === 'synced');

    // What the app does on every ledger change.
    const stop = a.store.subscribe(() => {
      const snap = a.store.getSnapshot();
      void a.svc.recordDetections([finding as never], snap.findingStates).catch(() => undefined);
    });
    await a.svc.restoreBackup(backup);
    stop();
    const after = await a.store.exportAll(true);
    expect(after.transactions).toHaveLength(500);
    expect(after.findingStates.find((s) => s.id === finding.id)?.status).toBe('reviewed');
    expect(after.goals.some((g) => g.id === extra.id)).toBe(false);
  }, 90_000);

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
