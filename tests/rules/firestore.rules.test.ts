/**
 * Security-rules tests against the Firestore emulator.
 * Run with `npm run test:rules` (requires a Java runtime for the emulator).
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';

let env: RulesTestEnvironment;
const T = '2026-03-01T00:00:00.000Z';

const tx = (over: Record<string, unknown> = {}) => ({
  id: 'tx1', createdAt: T, updatedAt: T, rev: 1, type: 'expense', amountMinor: 8500, accountId: 'acc1',
  occurredAt: T, tags: [], merchant: 'Sukiya', ...over,
});
const account = (over: Record<string, unknown> = {}) => ({
  id: 'acc1', createdAt: T, updatedAt: T, rev: 1, name: 'SCB', type: 'bank', currency: 'THB',
  openingBalanceMinor: 100000, openingDate: T, icon: 'landmark', color: '#3339a9', archived: false, ...over,
});

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-foundyledger',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => env.clearFirestore());

const alice = () => env.authenticatedContext('alice').firestore();
const bob = () => env.authenticatedContext('bob').firestore();
const anon = () => env.unauthenticatedContext().firestore();

describe('data isolation', () => {
  it('denies all unauthenticated access', async () => {
    await assertFails(anon().doc('users/alice/transactions/tx1').get());
    await assertFails(anon().doc('users/alice/transactions/tx1').set(tx()));
    await assertFails(anon().collection('users').get());
  });

  it('lets a user read and write only their own records', async () => {
    await assertSucceeds(alice().doc('users/alice/transactions/tx1').set(tx()));
    await assertSucceeds(alice().doc('users/alice/transactions/tx1').get());
    await assertSucceeds(alice().collection('users/alice/transactions').get());
  });

  it('blocks cross-account reads, writes, listing and deletes', async () => {
    await assertSucceeds(alice().doc('users/alice/transactions/tx1').set(tx()));
    await assertFails(bob().doc('users/alice/transactions/tx1').get());
    await assertFails(bob().collection('users/alice/transactions').get());
    await assertFails(bob().doc('users/alice/transactions/tx2').set(tx({ id: 'tx2' })));
    await assertFails(bob().doc('users/alice/transactions/tx1').delete());
    await assertFails(bob().collectionGroup('transactions').get());
  });

  it('denies the user root document and unknown collections', async () => {
    await assertFails(alice().doc('users/alice').set({ x: 1 }));
    await assertFails(alice().doc('users/alice/secrets/x').set({ id: 'x' }));
    await assertFails(alice().doc('other/x').get());
  });
});

describe('validation', () => {
  const ref = () => alice().doc('users/alice/transactions/tx1');
  it('rejects non-integer or invalid amounts', async () => {
    await assertFails(ref().set(tx({ amountMinor: 85.5 })));
    await assertFails(ref().set(tx({ amountMinor: -100 })));
    await assertFails(ref().set(tx({ amountMinor: 0 })));
    await assertFails(ref().set(tx({ amountMinor: '100' })));
    await assertFails(ref().set(tx({ type: 'adjustment', amountMinor: 0 })));
    await assertSucceeds(ref().set(tx({ type: 'adjustment', amountMinor: -500 })));
  });

  it('enforces transfer structure', async () => {
    await assertFails(ref().set(tx({ type: 'transfer' })));
    await assertFails(ref().set(tx({ type: 'transfer', toAccountId: 'acc1' })));
    await assertFails(ref().set(tx({ type: 'expense', toAccountId: 'acc2' })));
    await assertSucceeds(ref().set(tx({ type: 'transfer', toAccountId: 'acc2' })));
  });

  it('rejects unknown fields, bad types and mismatched ids', async () => {
    await assertFails(ref().set(tx({ secret: 'x' })));
    await assertFails(ref().set(tx({ type: 'withdrawal' })));
    await assertFails(ref().set(tx({ id: 'other' })));
  });

  it('keeps account currency fixed', async () => {
    const a = alice().doc('users/alice/accounts/acc1');
    await assertSucceeds(a.set(account()));
    await assertFails(a.set(account({ currency: 'USD', rev: 2 })));
    await assertSucceeds(a.set(account({ name: 'SCB Savings', rev: 2 })));
  });
});

const goal = (over: Record<string, unknown> = {}) => ({
  id: 'goal1', createdAt: T, updatedAt: T, rev: 1, name: 'Laptop', currency: 'THB', targetMinor: 45_000_00, savedMinor: 0, archived: false, ...over,
});
const template = (over: Record<string, unknown> = {}) => ({
  id: 'tpl1', createdAt: T, updatedAt: T, rev: 1, name: 'BTS', type: 'expense', accountId: 'acc1', amountMinor: 47_00, ...over,
});

describe.each([
  ['goals', 'goal1', goal],
  ['templates', 'tpl1', template],
] as const)('%s', (name, docId, make) => {
  const path = `users/alice/${name}/${docId}`;

  it('can be created, read, listed, updated and deleted by the owner', async () => {
    const ref = alice().doc(path);
    await assertSucceeds(ref.set(make()));
    await assertSucceeds(ref.get());
    await assertSucceeds(alice().collection(`users/alice/${name}`).get());
    await assertSucceeds(ref.set(make({ name: 'Renamed', rev: 2 })));
    await assertSucceeds(ref.delete());
  });

  it('is closed to other users and anonymous visitors', async () => {
    await assertSucceeds(alice().doc(path).set(make()));
    for (const db of [bob(), anon()]) {
      await assertFails(db.doc(path).get());
      await assertFails(db.collection(`users/alice/${name}`).get());
      await assertFails(db.doc(path).set(make({ rev: 2 })));
      await assertFails(db.doc(path).delete());
    }
  });

  it('rejects stale or skipped revisions', async () => {
    const ref = alice().doc(path);
    await assertSucceeds(ref.set(make()));
    await assertSucceeds(ref.set(make({ name: 'Two', rev: 2 })));
    await assertFails(ref.set(make({ name: 'Stale', rev: 2 })));
    await assertFails(ref.set(make({ name: 'Older', rev: 1 })));
    await assertFails(ref.set(make({ name: 'Skipped', rev: 4 })));
  });

  it('rejects unknown fields, mismatched ids, blank names and missing timestamps', async () => {
    const ref = alice().doc(path);
    await assertFails(ref.set(make({ secret: 'x' })));
    await assertFails(ref.set(make({ id: 'other' })));
    await assertFails(ref.set(make({ name: '' })));
    await assertFails(ref.set(make({ name: 'x'.repeat(81) })));
    await assertFails(ref.set(make({ createdAt: 'yesterday' })));
    await assertFails(ref.set(make({ rev: 0 })));
  });
});

describe('goal and template values', () => {
  it('rejects invalid goal money, currency and dates', async () => {
    const ref = alice().doc('users/alice/goals/goal1');
    for (const bad of [{ targetMinor: 0 }, { targetMinor: -1 }, { targetMinor: 10.5 }, { savedMinor: -1 }, { savedMinor: '5' }, { currency: 'baht' }, { targetDate: '31/12/2026' }])
      await assertFails(ref.set(goal(bad)));
    await assertSucceeds(ref.set(goal({ targetDate: '2026-12-31', notes: 'ok' })));
  });

  it('rejects invalid template types and amounts, but allows an open amount', async () => {
    const ref = alice().doc('users/alice/templates/tpl1');
    for (const bad of [{ type: 'refund' }, { amountMinor: 0 }, { amountMinor: 1.5 }, { accountId: '' }])
      await assertFails(ref.set(template(bad)));
    const { amountMinor: _omitted, ...open } = template();
    await assertSucceeds(ref.set(open));
  });
});

describe('concurrent edit protection', () => {
  it('requires rev to increase by exactly one', async () => {
    const ref = alice().doc('users/alice/transactions/tx1');
    await assertSucceeds(ref.set(tx()));
    await assertFails(ref.set(tx({ amountMinor: 9000, rev: 1 })));
    await assertFails(ref.set(tx({ amountMinor: 9000, rev: 3 })));
    await assertSucceeds(ref.set(tx({ amountMinor: 9000, rev: 2 })));
  });

  it('keeps the audit log append-only', async () => {
    const ref = alice().doc('users/alice/auditLog/log1');
    const entry = { id: 'log1', at: T, kind: 'transaction.create', summary: 'Recorded expense' };
    await assertSucceeds(ref.set(entry));
    await assertFails(ref.set({ ...entry, summary: 'tampered' }));
    await assertFails(bob().doc('users/alice/auditLog/log2').set({ ...entry, id: 'log2' }));
  });
});
