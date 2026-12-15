import { afterEach, describe, expect, it } from 'vitest';
import { LocalStore } from '../../src/db/dexie';
import { LedgerService } from '../../src/services/ledgerService';
import { seedDemo } from '../../src/demo/demoData';
import { balancesByAccount, runningBalances } from '../../src/domain/ledger';
import { runAudit, FINDING_LABELS } from '../../src/domain/audit';

const stores: LocalStore[] = [];
afterEach(async () => {
  while (stores.length) await stores.pop()!.destroy();
});

describe('demo data', () => {
  it('is valid, plausible and gives the Audit Centre a small, deliberate set of findings', async () => {
    const store = new LocalStore('demo', `demo-test-${Math.random()}`);
    stores.push(store);
    await seedDemo(new LedgerService(store), 'Asia/Bangkok');
    for (let i = 0; i < 300 && !(store.getSnapshot().ready && store.getSnapshot().reconciliations.length); i++) await new Promise((r) => setTimeout(r, 10));
    const snap = store.getSnapshot();
    expect(snap.transactions.length).toBeGreaterThan(200);

    const balances = balancesByAccount(snap.accounts, snap.transactions);
    for (const a of snap.accounts) expect(balances.get(a.id)!, a.name).toBeGreaterThan(0);
    // No account dips below zero at any point.
    for (const a of snap.accounts) {
      const lowest = Math.min(a.openingBalanceMinor, ...runningBalances(a, snap.transactions).map((p) => p.balanceMinor));
      expect(lowest, `${a.name} lowest balance`).toBeGreaterThanOrEqual(0);
    }

    const findings = runAudit({
      accounts: snap.accounts,
      transactions: snap.transactions,
      categories: snap.categories,
      recurring: snap.recurring,
      reconciliations: snap.reconciliations,
      now: new Date(),
      timeZone: 'Asia/Bangkok',
    });
    const summary = findings.map((f) => `${FINDING_LABELS[f.type]}: ${f.title}`);
    expect(findings.length, summary.join('\n')).toBeLessThanOrEqual(6);
    const types = new Set(findings.map((f) => f.type));
    expect(types.has('duplicate'), summary.join('\n')).toBe(true);
    expect(types.has('negative_balance')).toBe(false);
    expect(snap.reconciliations[0]?.status).toBe('matched');
  });
});
