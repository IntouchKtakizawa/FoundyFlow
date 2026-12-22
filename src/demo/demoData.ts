/**
 * Synthetic demo data. Deterministic (seeded PRNG) and generated relative to
 * today so the dashboard always has recent activity. Lives only in the
 * separate demo database; never mixed with real records.
 */
import type { WriteOp } from '../db/types';
import type { LedgerService } from '../services/ledgerService';
import { defaultCategoryRecords, defaultRuleRecords, defaultSettings } from '../domain/defaults';
import { suggestCategory } from '../domain/categorize';
import { addDays, addMonths, dayKey, fromLocalInputValue, parseDayKey } from '../lib/dates';
import { parseEntity } from '../types/schemas';
import { computeBreakdown } from '../domain/reconciliation';

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function seedDemo(service: LedgerService, timeZone = 'Asia/Bangkok'): Promise<void> {
  const rand = mulberry32(20261215);
  const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)]!;
  const between = (min: number, max: number) => Math.round(min + rand() * (max - min));
  const nowIso = new Date().toISOString();
  const today = dayKey(new Date(), timeZone);
  const { year, month } = parseDayKey(today);
  const start = addMonths(`${year}-${String(month).padStart(2, '0')}-01`, -4, 1);
  const at = (day: string, hh: number, mm = 0) => fromLocalInputValue(`${day}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`, timeZone)!;

  const categories = defaultCategoryRecords(nowIso);
  const rules = defaultRuleRecords(nowIso);
  const settings = { ...defaultSettings(nowIso), onboardingComplete: true, defaultAccountId: 'demo-scb' };

  const acct = (id: string, name: string, type: 'bank' | 'cash' | 'savings' | 'wallet', opening: number, color: string, icon: string, institution?: string) =>
    parseEntity('accounts', {
      id, name, type, currency: 'THB', openingBalanceMinor: opening, openingDate: at(start, 0), icon, color, institution,
      archived: false, createdAt: nowIso, updatedAt: nowIso, rev: 1,
    });
  const accounts = [
    acct('demo-scb', 'SCB Everyday', 'bank', 18_500_00, '#4e2a84', 'landmark', 'SCB'),
    acct('demo-cash', 'Cash wallet', 'cash', 1_500_00, '#5f7a1f', 'banknote'),
    acct('demo-kbank', 'KBank Savings', 'savings', 42_000_00, '#138f2d', 'piggy-bank', 'KBank'),
    acct('demo-truemoney', 'E-wallet', 'wallet', 300_00, '#c4502f', 'smartphone'),
  ];

  let n = 0;
  const txs: ReturnType<typeof parseEntity<'transactions'>>[] = [];
  const add = (fields: Record<string, unknown>) => {
    const merchant = fields.merchant as string | undefined;
    const type = fields.type as string;
    const categoryId =
      fields.categoryId ?? (type === 'expense' ? suggestCategory(merchant, rules, categories) : undefined);
    txs.push(
      parseEntity('transactions', {
        id: `demo-tx-${++n}`, tags: [], createdAt: nowIso, updatedAt: nowIso, rev: 1, ...fields, ...(categoryId ? { categoryId } : {}),
      }),
    );
  };

  for (let d = start; d <= today; d = addDays(d, 1)) {
    const { day } = parseDayKey(d);
    if (day === 1) add({ type: 'income', amountMinor: 15_000_00, accountId: 'demo-scb', categoryId: 'cat-allowance', merchant: 'Family allowance', occurredAt: at(d, 9) });
    if (day === 15 && rand() > 0.3) add({ type: 'income', amountMinor: between(3_000, 9_000) * 100, accountId: 'demo-scb', categoryId: 'cat-freelance', merchant: 'Design client', description: 'Freelance invoice', occurredAt: at(d, 14) });
    if (day === 2) add({ type: 'transfer', amountMinor: 2_000_00, accountId: 'demo-scb', toAccountId: 'demo-kbank', description: 'Monthly savings', occurredAt: at(d, 10) });
    if (day === 15) add({ type: 'expense', amountMinor: 129_00, accountId: 'demo-scb', merchant: 'Spotify', recurringId: 'demo-rec-spotify', recurringDate: d, occurredAt: at(d, 7) });
    if (day === 5) add({ type: 'expense', amountMinor: 140_00, accountId: 'demo-scb', merchant: 'GitHub', recurringId: 'demo-rec-github', recurringDate: d, occurredAt: at(d, 7) });
    if (day === 20 && d < addDays(today, -10)) add({ type: 'expense', amountMinor: 419_00, accountId: 'demo-scb', merchant: 'Netflix', recurringId: 'demo-rec-netflix', recurringDate: d, occurredAt: at(d, 20) });
    // Weekly cash withdrawal into the cash wallet, and an e-wallet top-up.
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    // Sized so neither wallet runs dry: cash spend is ~500/week, e-wallet ~800/week.
    if (dow === 1) add({ type: 'transfer', amountMinor: 600_00, accountId: 'demo-scb', toAccountId: 'demo-cash', description: 'ATM withdrawal', occurredAt: at(d, 8, 15) });
    if (dow === 1 || dow === 4) add({ type: 'transfer', amountMinor: 500_00, accountId: 'demo-scb', toAccountId: 'demo-truemoney', description: 'Top-up', occurredAt: at(d, 7, 30) });
    // Daily food and transport.
    add({ type: 'expense', amountMinor: between(45, 95) * 100, accountId: 'demo-cash', merchant: pick(['Sukiya', '7-Eleven', 'Noodle stall']), categoryId: 'cat-food', occurredAt: at(d, 12, between(0, 50)) });
    if (rand() > 0.35) add({ type: 'expense', amountMinor: between(60, 180) * 100, accountId: 'demo-truemoney', merchant: pick(['Starbucks', 'GrabFood', 'Sukiya']), occurredAt: at(d, 18, between(0, 50)) });
    if (dow >= 1 && dow <= 5) add({ type: 'expense', amountMinor: between(32, 62) * 100, accountId: 'demo-truemoney', merchant: pick(['BTS Skytrain', 'MRT']), occurredAt: at(d, 8, between(0, 30)) });
    if (rand() > 0.9) add({ type: 'expense', amountMinor: between(250, 1_800) * 100, accountId: 'demo-scb', merchant: pick(['Shopee', 'Lazada', 'Boots']), occurredAt: at(d, 21) });
    if (rand() > 0.96) add({ type: 'expense', amountMinor: between(150, 600) * 100, accountId: 'demo-scb', merchant: 'Cinema', categoryId: 'cat-entertainment', occurredAt: at(d, 19) });
  }

  // A refunded order, a likely duplicate and an uncategorised purchase, so the Audit Centre has something to show.
  const recent = addDays(today, -6);
  add({ type: 'expense', amountMinor: 1_290_00, accountId: 'demo-scb', merchant: 'Shopee', description: 'Headphones', occurredAt: at(addDays(today, -12), 20) });
  const order = txs[txs.length - 1]!;
  add({ type: 'refund', amountMinor: 1_290_00, accountId: 'demo-scb', merchant: 'Shopee', refundOf: order.id, description: 'Returned headphones', occurredAt: at(addDays(today, -8), 11) });
  add({ type: 'expense', amountMinor: 85_00, accountId: 'demo-cash', merchant: 'Sukiya', occurredAt: at(recent, 13, 5) });
  add({ type: 'expense', amountMinor: 85_00, accountId: 'demo-cash', merchant: 'Sukiya', occurredAt: at(recent, 13, 9) });
  add({ type: 'expense', amountMinor: 350_00, accountId: 'demo-scb', merchant: 'Market stall', occurredAt: at(addDays(today, -3), 10) });

  const rec = (id: string, name: string, merchant: string, amountMinor: number, day: number, kind: 'expense' | 'income' = 'expense', categoryId?: string) =>
    parseEntity('recurring', {
      id, name, kind, amountMinor, accountId: 'demo-scb', merchant, categoryId, frequency: 'monthly',
      startDate: `${start.slice(0, 8)}${String(day).padStart(2, '0')}`,
      skippedDates: [], active: true, createdAt: nowIso, updatedAt: nowIso, rev: 1,
    });
  const recurring = [
    rec('demo-rec-spotify', 'Spotify Premium', 'Spotify', 129_00, 15, 'expense', 'cat-subscriptions'),
    rec('demo-rec-github', 'GitHub Pro', 'GitHub', 140_00, 5, 'expense', 'cat-technology'),
    rec('demo-rec-netflix', 'Netflix', 'Netflix', 419_00, 20, 'expense', 'cat-subscriptions'),
    rec('demo-rec-allowance', 'Family allowance', 'Family allowance', 15_000_00, 1, 'income', 'cat-allowance'),
  ];

  const budget = (id: string, name: string, amountMinor: number, categoryId?: string) =>
    parseEntity('budgets', { id, name, categoryId, currency: 'THB', amountMinor, period: 'monthly', warnAtPercent: 80, archived: false, createdAt: nowIso, updatedAt: nowIso, rev: 1 });
  const budgets = [
    budget('demo-bud-all', 'Monthly spending', 14_000_00),
    budget('demo-bud-food', 'Food and drinks', 6_500_00, 'cat-food'),
    budget('demo-bud-shop', 'Shopping', 2_000_00, 'cat-shopping'),
  ];

  const goal = (id: string, name: string, targetMinor: number, savedMinor: number, monthsAhead?: number, notes?: string) =>
    parseEntity('goals', {
      id, name, currency: 'THB', targetMinor, savedMinor, targetDate: monthsAhead ? addMonths(today, monthsAhead, 1) : undefined, notes,
      archived: false, createdAt: nowIso, updatedAt: nowIso, rev: 1,
    });
  const goals = [
    goal('demo-goal-emergency', 'Emergency fund', 90_000_00, 42_000_00, 12, 'Three months of living costs'),
    goal('demo-goal-laptop', 'New laptop', 45_000_00, 31_500_00, 5),
    goal('demo-goal-trip', 'Trip to Japan', 60_000_00, 9_000_00),
  ];

  const template = (id: string, name: string, type: 'expense' | 'income' | 'transfer', fields: Record<string, unknown>) =>
    parseEntity('templates', { id, name, type, createdAt: nowIso, updatedAt: nowIso, rev: 1, ...fields });
  const templates = [
    template('demo-tpl-bts', 'BTS to campus', 'expense', { amountMinor: 47_00, accountId: 'demo-truemoney', categoryId: 'cat-transport', merchant: 'BTS Skytrain' }),
    template('demo-tpl-lunch', 'Lunch', 'expense', { accountId: 'demo-cash', categoryId: 'cat-food', merchant: 'Sukiya' }),
    template('demo-tpl-topup', 'E-wallet top-up', 'transfer', { amountMinor: 500_00, accountId: 'demo-scb', toAccountId: 'demo-truemoney' }),
  ];

  const ops: WriteOp[] = [
    { kind: 'put', collection: 'settings', value: parseEntity('settings', settings) },
    ...categories.map((v) => ({ kind: 'put' as const, collection: 'categories' as const, value: v })),
    ...rules.map((v) => ({ kind: 'put' as const, collection: 'rules' as const, value: v })),
    ...accounts.map((v) => ({ kind: 'put' as const, collection: 'accounts' as const, value: v })),
    ...txs.map((v) => ({ kind: 'put' as const, collection: 'transactions' as const, value: v })),
    ...recurring.map((v) => ({ kind: 'put' as const, collection: 'recurring' as const, value: v })),
    ...budgets.map((v) => ({ kind: 'put' as const, collection: 'budgets' as const, value: v })),
    ...goals.map((v) => ({ kind: 'put' as const, collection: 'goals' as const, value: v })),
    ...templates.map((v) => ({ kind: 'put' as const, collection: 'templates' as const, value: v })),
  ];
  await service.store.commit(ops);
  // Reconcile the savings account so the history has a matched reconciliation.
  const savings = accounts[2]!;
  const asOf = at(addDays(today, -1), 9);
  const expected = computeBreakdown(savings, txs, new Date(asOf)).expectedMinor;
  await service.reconcileAccount(savings, txs, asOf, expected, 'Checked against the bank app (demo)');
}
