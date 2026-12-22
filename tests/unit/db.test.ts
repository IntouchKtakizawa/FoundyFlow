import { afterEach, describe, expect, it } from 'vitest';
import Dexie from 'dexie';
import { LocalStore, SCHEMA_V1 } from '../../src/db/dexie';
import { LedgerService } from '../../src/services/ledgerService';
import { ConcurrentEditError } from '../../src/db/types';
import { buildBackup, buildEncryptedBackup, parseBackup, BackupError } from '../../src/lib/backup';
import { previewImport, transactionsToCsv, parseCsv, csvCell } from '../../src/lib/csv';
import { balancesByAccount } from '../../src/domain/ledger';

let counter = 0;
const stores: LocalStore[] = [];
function freshStore(name = `test-db-${++counter}`) {
  const s = new LocalStore('local', name);
  stores.push(s);
  return s;
}
async function ready(store: LocalStore) {
  for (let i = 0; i < 100 && !store.getSnapshot().ready; i++) await new Promise((r) => setTimeout(r, 10));
}
async function settle(store: LocalStore, predicate: () => boolean) {
  for (let i = 0; i < 200 && !predicate(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(predicate()).toBe(true);
  return store.getSnapshot();
}
afterEach(async () => {
  while (stores.length) await stores.pop()!.dispose();
});

async function seeded() {
  const store = freshStore();
  await ready(store);
  const svc = new LedgerService(store);
  await svc.ensureSeeded();
  await settle(store, () => !!store.getSnapshot().settings);
  const scb = await svc.createAccount({ name: 'SCB', type: 'bank', currency: 'THB', openingBalanceMinor: 1_000_00, openingDate: '2026-01-01T00:00:00.000Z', institution: 'SCB' });
  const cash = await svc.createAccount({ name: 'Cash', type: 'cash', currency: 'THB', openingBalanceMinor: 500_00, openingDate: '2026-01-01T00:00:00.000Z' });
  return { store, svc, scb, cash };
}

describe('LocalStore persistence', () => {
  it('seeds defaults idempotently', async () => {
    const { store, svc } = await seeded();
    const before = store.getSnapshot().categories.length;
    expect(before).toBe(18);
    expect(store.getSnapshot().categories).toContainEqual(expect.objectContaining({ id: 'cat-chore', name: 'Chore', kind: 'income' }));
    await svc.ensureSeeded();
    expect((await store.exportAll()).categories).toHaveLength(18);
  });

  it('adds Chore to an existing ledger without changing its records', async () => {
    const { store, svc, cash } = await seeded();
    await svc.createTransaction({
      type: 'income',
      amountMinor: 25_00,
      accountId: cash.id,
      categoryId: 'cat-allowance',
      occurredAt: '2026-02-01T00:00:00.000Z',
    });
    await store.commit([{ kind: 'delete', collection: 'categories', id: 'cat-chore' }]);
    await settle(store, () => !store.getSnapshot().categories.some((c) => c.id === 'cat-chore'));
    const before = await store.exportAll();

    await svc.ensureSeeded();
    await settle(store, () => store.getSnapshot().categories.some((c) => c.id === 'cat-chore'));
    await svc.ensureSeeded();

    const after = await store.exportAll();
    const added = after.categories.filter((c) => c.id === 'cat-chore');
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ name: 'Chore', kind: 'income', archived: false });
    expect({ ...after, categories: after.categories.filter((c) => c.id !== 'cat-chore') }).toEqual(before);
  });

  it('persists data across store instances (reload)', async () => {
    const name = `persist-${++counter}`;
    const s1 = freshStore(name);
    await ready(s1);
    const svc = new LedgerService(s1);
    const acct = await svc.createAccount({ name: 'SCB', type: 'bank', currency: 'THB', openingBalanceMinor: 0, openingDate: '2026-01-01T00:00:00.000Z' });
    await svc.createTransaction({ type: 'income', amountMinor: 123_45, accountId: acct.id, occurredAt: '2026-02-01T00:00:00.000Z' });
    await s1.dispose();
    stores.splice(stores.indexOf(s1), 1);
    const s2 = freshStore(name);
    const snap = await settle(s2, () => s2.getSnapshot().transactions.length === 1);
    expect(snap.transactions[0]!.amountMinor).toBe(123_45);
    expect(snap.accounts[0]!.name).toBe('SCB');
  });

  it('records transfers atomically as one record affecting both accounts', async () => {
    const { store, svc, scb, cash } = await seeded();
    await svc.createTransaction({ type: 'transfer', amountMinor: 200_00, accountId: scb.id, toAccountId: cash.id, occurredAt: '2026-02-01T00:00:00.000Z' });
    const snap = await settle(store, () => store.getSnapshot().transactions.length === 1);
    const b = balancesByAccount(snap.accounts, snap.transactions);
    expect(b.get(scb.id)).toBe(800_00);
    expect(b.get(cash.id)).toBe(700_00);
  });

  it('rejects invalid writes and leaves the database unchanged', async () => {
    const { store, svc, scb } = await seeded();
    await expect(svc.createTransaction({ type: 'expense', amountMinor: 12.5, accountId: scb.id, occurredAt: '2026-02-01T00:00:00.000Z' })).rejects.toThrow();
    await expect(svc.createTransaction({ type: 'expense', amountMinor: -5, accountId: scb.id, occurredAt: '2026-02-01T00:00:00.000Z' })).rejects.toThrow();
    await expect(svc.createTransaction({ type: 'transfer', amountMinor: 5, accountId: scb.id, occurredAt: '2026-02-01T00:00:00.000Z' })).rejects.toThrow();
    expect((await store.exportAll()).transactions).toHaveLength(0);
  });

  it('edits and deletes transactions with audit history, and supports undo', async () => {
    const { store, svc, scb } = await seeded();
    const t = await svc.createTransaction({ type: 'expense', amountMinor: 50_00, accountId: scb.id, merchant: 'Sukiya', occurredAt: '2026-02-01T00:00:00.000Z' });
    const edited = await svc.updateTransaction(t, { amountMinor: 55_00, merchant: undefined, description: 'Lunch' });
    expect(edited.rev).toBe(2);
    expect(edited.merchant).toBeUndefined();
    await svc.deleteTransactions([edited]);
    expect((await store.exportAll()).transactions).toHaveLength(0);
    await svc.restoreTransactions([edited]);
    const all = await store.exportAll();
    expect(all.transactions.map((x) => x.id)).toEqual([t.id]);
    const kinds = all.auditLog.map((l) => l.kind).sort();
    expect(kinds).toEqual(['account.create', 'account.create', 'transaction.create', 'transaction.create', 'transaction.delete', 'transaction.update']);
    const upd = all.auditLog.find((l) => l.kind === 'transaction.update')!;
    expect(JSON.parse(upd.before!).amountMinor).toBe(50_00);
    expect(JSON.parse(upd.after!).amountMinor).toBe(55_00);
  });

  it('rejects stale edits (concurrent edit protection)', async () => {
    const { svc, scb } = await seeded();
    const t = await svc.createTransaction({ type: 'expense', amountMinor: 50_00, accountId: scb.id, occurredAt: '2026-02-01T00:00:00.000Z' });
    await svc.updateTransaction(t, { amountMinor: 60_00 });
    await expect(svc.updateTransaction(t, { amountMinor: 70_00 })).rejects.toBeInstanceOf(ConcurrentEditError);
  });

  it('re-applies a rejected edit on top of the saved version, guarded by rev and logged', async () => {
    const { store, svc, scb } = await seeded();
    const t = await svc.createTransaction({ type: 'expense', amountMinor: 50_00, accountId: scb.id, occurredAt: '2026-02-01T00:00:00.000Z' });
    const saved = await svc.updateTransaction(t, { amountMinor: 60_00 }); // "the other device"
    const conflict = { id: 'c1', collection: 'transactions' as const, entityId: t.id, attempted: { ...t, amountMinor: 70_00, rev: 2 }, reason: 'stale', at: t.createdAt };
    await svc.reapplyConflict(conflict, saved);
    const snap = await settle(store, () => store.getSnapshot().transactions.find((x) => x.id === t.id)?.amountMinor === 70_00);
    const now = snap.transactions.find((x) => x.id === t.id)!;
    expect(now.rev).toBe(saved.rev + 1);
    const log = snap.auditLog.find((e) => e.entityId === t.id && /Re-applied/.test(e.summary))!;
    expect(JSON.parse(log.before!).amountMinor).toBe(60_00);
    expect(JSON.parse(log.after!).amountMinor).toBe(70_00);
    // Re-applying against an outdated "current" is still refused.
    await expect(svc.reapplyConflict(conflict, saved)).rejects.toBeInstanceOf(ConcurrentEditError);
  });

  it('refuses to delete accounts with history', async () => {
    const { store, svc, scb } = await seeded();
    await svc.createTransaction({ type: 'expense', amountMinor: 1_00, accountId: scb.id, occurredAt: '2026-02-01T00:00:00.000Z' });
    const snap = await settle(store, () => store.getSnapshot().transactions.length === 1);
    await expect(svc.deleteAccount(scb, snap.transactions)).rejects.toThrow(/Archive/);
    await svc.updateAccount(scb, { archived: true });
    expect((await store.exportAll()).accounts.find((a) => a.id === scb.id)?.archived).toBe(true);
  });

  it('stores reconciliations without creating transactions', async () => {
    const { store, svc, scb } = await seeded();
    await svc.createTransaction({ type: 'expense', amountMinor: 100_00, accountId: scb.id, occurredAt: '2026-02-01T00:00:00.000Z' });
    const snap = await settle(store, () => store.getSnapshot().transactions.length === 1);
    const r = await svc.reconcileAccount(scb, snap.transactions, '2026-03-01T00:00:00.000Z', 850_00);
    expect(r.status).toBe('discrepancy');
    expect(r.differenceMinor).toBe(-50_00);
    expect((await store.exportAll()).transactions).toHaveLength(1);
  });
});

describe('database migrations', () => {
  it('upgrades a v1 database to the latest version, keeping rows and backfilling rev and tags', async () => {
    const name = `migrate-${++counter}`;
    const v1 = new Dexie(name);
    v1.version(1).stores(SCHEMA_V1);
    await v1.open();
    await v1.table('accounts').put({ id: 'a1', name: 'Old', type: 'bank', currency: 'THB', openingBalanceMinor: 10_00, openingDate: '2026-01-01T00:00:00.000Z', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' });
    await v1.table('transactions').put({ id: 't1', type: 'expense', amountMinor: 1_00, accountId: 'a1', occurredAt: '2026-02-01T00:00:00.000Z', createdAt: '2026-02-01T00:00:00.000Z', updatedAt: '2026-02-01T00:00:00.000Z' });
    v1.close();

    const store = freshStore(name);
    const snap = await settle(store, () => store.getSnapshot().transactions.length === 1);
    expect(store.db.verno).toBe(3);
    expect(snap.transactions[0]).toMatchObject({ id: 't1', rev: 1, tags: [] });
    expect(snap.accounts[0]).toMatchObject({ id: 'a1', rev: 1 });
    expect(store.db.tables.map((t) => t.name)).toEqual(expect.arrayContaining(['auditLog', 'findingStates', 'goals', 'templates']));
  });
});

describe('backup and restore', () => {
  it('round-trips a plain JSON backup', async () => {
    const { store, svc, scb, cash } = await seeded();
    await svc.createTransaction({ type: 'transfer', amountMinor: 10_00, accountId: scb.id, toAccountId: cash.id, occurredAt: '2026-02-01T00:00:00.000Z' });
    const data = await store.exportAll();
    const text = buildBackup(data);
    const parsed = await parseBackup(text);
    expect(parsed.counts.transactions).toBe(1);

    const target = freshStore();
    await ready(target);
    await new LedgerService(target).restoreBackup(parsed.data);
    const restored = await target.exportAll();
    expect(restored.transactions).toEqual(data.transactions);
    expect(restored.accounts).toEqual(data.accounts);
    expect(restored.auditLog.length).toBe(data.auditLog.length + 1);
  });

  it('restores a backup made before goals and templates existed', async () => {
    const { store } = await seeded();
    const old = JSON.parse(buildBackup(await store.exportAll()));
    old.schemaVersion = 2;
    delete old.data.goals;
    delete old.data.templates;
    const parsed = await parseBackup(JSON.stringify(old));
    expect(parsed.data.goals).toEqual([]);
    expect(parsed.data.templates).toEqual([]);
    expect(parsed.data.accounts.length).toBeGreaterThan(0);
  });

  it('round-trips an encrypted backup and rejects a wrong passphrase', async () => {
    const { store } = await seeded();
    const data = await store.exportAll();
    const text = await buildEncryptedBackup(data, 'correct horse battery');
    expect(JSON.parse(text)).not.toHaveProperty('data');
    await expect(parseBackup(text)).rejects.toBeInstanceOf(BackupError);
    await expect(parseBackup(text, 'wrong passphrase!!')).rejects.toThrow(/passphrase/);
    const parsed = await parseBackup(text, 'correct horse battery');
    expect(parsed.data.accounts.map((a) => a.name).sort()).toEqual(['Cash', 'SCB']);
  }, 30_000);

  it('rejects malformed or inconsistent backups without writing', async () => {
    await expect(parseBackup('not json')).rejects.toThrow(/JSON/);
    await expect(parseBackup('{"format":"other"}')).rejects.toThrow(/not a FoundyFlow/);
    const bad = JSON.stringify({
      format: 'foundyledger-backup', schemaVersion: 2, appVersion: '0.1.0', exportedAt: 'x',
      data: { transactions: [{ id: 't', type: 'expense', amountMinor: 1.5, accountId: 'a', occurredAt: '2026-01-01T00:00:00Z', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', rev: 1 }] },
    });
    await expect(parseBackup(bad)).rejects.toThrow(/invalid/);
  });
});

describe('CSV import and export', () => {
  it('validates rows, prevents duplicate imports and round-trips export', async () => {
    const { store, svc, scb } = await seeded();
    const snap = await settle(store, () => store.getSnapshot().accounts.length === 2);
    const csv = [
      'date,time,type,amount,account,to_account,category,merchant,description,notes,tags',
      '2026-02-01,08:30,expense,85.00,SCB,,Food and drinks,Sukiya,Lunch,,food;lunch',
      '2026-02-01,08:30,expense,85.00,SCB,,Food and drinks,Sukiya,Lunch,,food;lunch',
      '2026-02-02,,income,"1,000.50",SCB,,Allowance,Mum,,,',
      '2026-02-03,,transfer,200,SCB,Cash,,,,,',
      '2026-02-30,,expense,10,SCB,,,,,,',
      '2026-02-04,,expense,1.234,SCB,,,,,,',
      '2026-02-05,,expense,10,Nowhere,,,,,,',
      '05/02/2026,,,-45.5,SCB,,,BTS Skytrain,,,',
    ].join('\n');
    const ctx = {
      accounts: snap.accounts,
      categories: snap.categories,
      existing: [],
      defaultAccountId: scb.id,
      timeZone: 'Asia/Bangkok',
      suggestCategory: (m: string | undefined) => (m?.includes('BTS') ? 'cat-transport' : undefined),
    };
    const p = previewImport(csv, ctx);
    // Two identical rows in one file are two real purchases (e.g. a round trip), not a duplicate import.
    expect(p.ok).toHaveLength(5);
    expect(p.duplicates).toBe(0);
    expect(p.errors).toBe(3);
    expect(new Set(p.ok.map((t) => t.id)).size).toBe(5);
    expect(p.rows.find((r) => r.line === 3)!.messages.join(' ')).toContain('Identical to an earlier row');
    const bts = p.ok.find((t) => t.merchant === 'BTS Skytrain')!;
    expect(bts).toMatchObject({ type: 'expense', amountMinor: 45_50, categoryId: 'cat-transport' });
    expect(p.ok.find((t) => t.type === 'income')!.amountMinor).toBe(1_000_50);
    expect(p.ok[0]!.occurredAt).toBe('2026-02-01T01:30:00.000Z');

    await svc.importTransactions(p.ok, 'test.csv');
    const after = await settle(store, () => store.getSnapshot().transactions.length === 5);
    // Re-importing the same file adds nothing.
    const again = previewImport(csv, { ...ctx, existing: after.transactions });
    expect(again.ok).toHaveLength(0);
    expect(again.duplicates).toBe(5);
    expect(again.errors).toBe(3);

    const out = transactionsToCsv(after.transactions, after.accounts, after.categories, 'Asia/Bangkok');
    const rows = parseCsv(out);
    expect(rows[0]).toContain('amount');
    expect(rows).toHaveLength(6);
    expect(out).toContain('1000.50');
  });

  it('reports missing required columns', () => {
    const p = previewImport('foo,bar\n1,2', { accounts: [], categories: [], existing: [], defaultAccountId: '', timeZone: 'Asia/Bangkok' });
    expect(p.missingColumns).toEqual(['date', 'amount']);
  });

  it('neutralises spreadsheet formulas in exported text', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-12.50', false)).toBe('-12.50');
    expect(csvCell('@cmd')).toBe("'@cmd");
  });
});
