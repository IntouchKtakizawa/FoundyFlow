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
