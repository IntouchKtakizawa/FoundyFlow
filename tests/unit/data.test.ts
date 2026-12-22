import { afterEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../../src/db/dexie';
import { LedgerService } from '../../src/services/ledgerService';
import { seedDemo } from '../../src/demo/demoData';
import { previewImport, similarMerchant, transactionsToCsv } from '../../src/lib/csv';
import type { Transaction } from '../../src/types/schemas';
import { account, tx } from './fixtures';

const scb = account({ id: 'scb', name: 'SCB' });
const cash = account({ id: 'cash', name: 'Cash' });
const preview = (csv: string, existing: Transaction[] = []) =>
  previewImport(csv, { accounts: [scb, cash], categories: [], existing, defaultAccountId: 'scb', timeZone: 'Asia/Bangkok' });
const lunch = (over: Partial<Transaction> = {}) => tx({ type: 'expense', amountMinor: 85_00, accountId: 'scb', merchant: 'Sukiya', ...over });
const HEAD = 'date,amount,type,merchant,account\n';

describe('CSV possible duplicates', () => {
  it('flags a row that matches a hand-entered transaction and leaves it out of the ready list', () => {
    const p = preview(`${HEAD}2026-03-10,85,expense,SUKIYA Siam Square,`, [lunch()]);
    expect(p.rows[0]!.status).toBe('possible');
    expect(p.rows[0]!.tx).toBeDefined();
    expect(p.ok).toHaveLength(0);
    expect(p.possible).toBe(1);
  });

  it('needs the same day, account, amount, type and a similar merchant', () => {
    const existing = [lunch()];
    for (const row of ['2026-03-11,85,expense,Sukiya,', '2026-03-10,86,expense,Sukiya,', '2026-03-10,85,income,Sukiya,', '2026-03-10,85,expense,Starbucks,', '2026-03-10,85,expense,Sukiya,Cash'])
      expect(preview(HEAD + row, existing).rows[0]!.status, row).toBe('ok');
  });

  it('uses the calendar day in the user’s time zone', () => {
    // 18:00 UTC on the 9th is already the 10th in Bangkok.
    const p = preview(`${HEAD}2026-03-10,85,expense,Sukiya,`, [lunch({ occurredAt: '2026-03-09T18:00:00.000Z' })]);
    expect(p.rows[0]!.status).toBe('possible');
  });

  it('lets one hand entry explain only one row', () => {
    const p = preview(`${HEAD}2026-03-10,85,expense,Sukiya,\n2026-03-10,85,expense,Sukiya,`, [lunch()]);
    expect(p.rows.map((r) => r.status)).toEqual(['possible', 'ok']);
  });

  it('blocks exact re-imports and re-imports of our own export', () => {
    const csv = `${HEAD}2026-03-10,85,expense,Sukiya,`;
    const first = preview(csv);
    expect(preview(csv, first.ok).rows[0]!.status).toBe('duplicate');
    const manual = lunch();
    const exported = transactionsToCsv([manual], [scb, cash], [], 'Asia/Bangkok');
    expect(preview(exported, [manual]).rows[0]!.status).toBe('duplicate');
  });

  it('rejects a row whose currency differs from the account', () => {
    expect(preview('date,amount,currency\n2026-03-10,85,USD').rows[0]!.status).toBe('error');
  });

  it('compares merchant names loosely but not blindly', () => {
    expect(similarMerchant('7-Eleven', '7 ELEVEN #1234')).toBe(true);
    expect(similarMerchant('', 'Anything')).toBe(true);
    expect(similarMerchant('ร้านข้าว', 'ร้านข้าว สยาม')).toBe(true);
    expect(similarMerchant('Grab', 'Lazada')).toBe(false);
  });
});

describe('restore and reset', () => {
  const stores: LocalStore[] = [];
  afterEach(async () => {
    while (stores.length) await stores.pop()!.destroy();
  });
  const until = async (p: () => boolean) => {
    for (let i = 0; i < 3000 && !p(); i++) await new Promise((r) => setTimeout(r, 10));
    expect(p()).toBe(true);
  };

  it('replaces the ledger, including goals and templates, without ever leaving it empty', { timeout: 60_000 }, async () => {
    const store = new LocalStore('demo', `restore-${Math.random()}`);
    stores.push(store);
    const svc = new LedgerService(store);
    await seedDemo(svc);
    const backup = await store.exportAll();
    expect(backup.goals.length).toBeGreaterThan(0);
    expect(backup.templates.length).toBeGreaterThan(0);
    await until(() => store.getSnapshot().goals.length === backup.goals.length);

    const extra = await svc.saveGoal({ name: 'Not in the backup', currency: 'THB', targetMinor: 100 });
    await until(() => store.getSnapshot().goals.some((g) => g.id === extra.id));
    let sawEmptySettings = false;
    const off = store.subscribe(() => (sawEmptySettings ||= !store.getSnapshot().settings));
    await svc.restoreBackup(backup);
    await until(() => !store.getSnapshot().goals.some((g) => g.id === extra.id));
    off();
    expect(sawEmptySettings).toBe(false);
    const after = await store.exportAll();
    expect(after.goals.map((g) => g.id).sort()).toEqual(backup.goals.map((g) => g.id).sort());
    expect(after.transactions).toHaveLength(backup.transactions.length);
  });

  it('does not seed defaults back into a ledger that is being deleted', async () => {
    const store = new LocalStore('local', `reset-${Math.random()}`);
    stores.push(store);
    const svc = new LedgerService(store);
    await until(() => store.getSnapshot().ready);
    await svc.ensureSeeded();
    await until(() => !!store.getSnapshot().settings);
    await svc.resetAll();
    await until(() => !store.getSnapshot().settings);
    await svc.ensureSeeded();
    expect((await store.exportAll()).categories).toHaveLength(0);
  });
});
