/**
 * Ledger core. Balances are never stored: they are derived from each account's
 * opening balance plus the effects of its transactions.
 *
 * Effects per transaction type (amounts are positive unless noted):
 *   income      +amount on account
 *   expense     −amount on account
 *   refund      +amount on account
 *   transfer    −amount on account, +(toAmount ?? amount) on destination
 *   adjustment  +signed amount on account
 *
 * An effect applies only when the transaction occurs at or after the affected
 * account's opening date (the opening balance already reflects earlier activity).
 */
import type { Account, Transaction } from '../types/schemas';
import { sumMinor } from '../lib/money';
import { dayKey } from '../lib/dates';

export interface Effect {
  accountId: string;
  deltaMinor: number;
}

export function txEffects(tx: Transaction): Effect[] {
  switch (tx.type) {
    case 'income':
    case 'refund':
      return [{ accountId: tx.accountId, deltaMinor: tx.amountMinor }];
    case 'expense':
      return [{ accountId: tx.accountId, deltaMinor: -tx.amountMinor }];
    case 'adjustment':
      return [{ accountId: tx.accountId, deltaMinor: tx.amountMinor }];
    case 'transfer': {
      const effects: Effect[] = [{ accountId: tx.accountId, deltaMinor: -tx.amountMinor }];
      if (tx.toAccountId) effects.push({ accountId: tx.toAccountId, deltaMinor: tx.toAmountMinor ?? tx.amountMinor });
      return effects;
    }
  }
}

export function appliesTo(account: Pick<Account, 'openingDate'>, tx: Pick<Transaction, 'occurredAt'>): boolean {
  return Date.parse(tx.occurredAt) >= Date.parse(account.openingDate);
}

export function byOccurred(a: Transaction, b: Transaction): number {
  return a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : a.createdAt < b.createdAt ? -1 : 1;
}

/** Balance of one account at an instant (inclusive). Without asOf: current balance including future-dated rows. */
export function accountBalance(account: Account, txs: readonly Transaction[], asOf?: Date): number {
  const limit = asOf?.getTime() ?? Number.POSITIVE_INFINITY;
  const deltas: number[] = [account.openingBalanceMinor];
  for (const tx of txs) {
    const t = Date.parse(tx.occurredAt);
    if (t > limit) continue;
    if (t < Date.parse(account.openingDate)) continue;
    for (const e of txEffects(tx)) if (e.accountId === account.id) deltas.push(e.deltaMinor);
  }
  return sumMinor(deltas);
}

export function balancesByAccount(
  accounts: readonly Account[],
  txs: readonly Transaction[],
  asOf?: Date,
): Map<string, number> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const totals = new Map<string, number>(accounts.map((a) => [a.id, a.openingBalanceMinor]));
  const limit = asOf?.getTime() ?? Number.POSITIVE_INFINITY;
  for (const tx of txs) {
    const t = Date.parse(tx.occurredAt);
    if (t > limit) continue;
    for (const e of txEffects(tx)) {
      const acct = byId.get(e.accountId);
      if (!acct || t < Date.parse(acct.openingDate)) continue;
      const next = (totals.get(e.accountId) ?? 0) + e.deltaMinor;
      if (!Number.isSafeInteger(next)) throw new RangeError('Balance exceeds safe integer range');
      totals.set(e.accountId, next);
    }
  }
  return totals;
}

/** Sum balances grouped by currency. Different currencies are never added together. */
export function totalsByCurrency(accounts: readonly Account[], balances: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  for (const a of accounts) {
    out.set(a.currency, sumMinor([out.get(a.currency) ?? 0, balances.get(a.id) ?? 0]));
  }
  return out;
}

/**
 * End-of-day balance for each day key, summed across the given accounts (which
 * must share a currency). Days before an account's opening date contribute 0.
 */
export function balanceHistory(
  accounts: readonly Account[],
  txs: readonly Transaction[],
  days: readonly string[],
  timeZone: string,
): { day: string; balanceMinor: number }[] {
  if (days.length === 0) return [];
  const ids = new Set(accounts.map((a) => a.id));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  // Daily delta map, including opening balances on their opening day.
  const deltas = new Map<string, number>();
  const add = (k: string, v: number) => deltas.set(k, (deltas.get(k) ?? 0) + v);
  for (const a of accounts) add(dayKey(a.openingDate, timeZone), a.openingBalanceMinor);
  for (const tx of txs) {
    for (const e of txEffects(tx)) {
      if (!ids.has(e.accountId)) continue;
      const acct = byId.get(e.accountId)!;
      if (!appliesTo(acct, tx)) continue;
      add(dayKey(tx.occurredAt, timeZone), e.deltaMinor);
    }
  }
  const first = days[0]!;
  let running = 0;
  for (const [k, v] of deltas) if (k < first) running += v;
  return days.map((day) => {
    running += deltas.get(day) ?? 0;
    return { day, balanceMinor: running };
  });
}

/** Running balance after each transaction (chronological) for one account. */
export function runningBalances(account: Account, txs: readonly Transaction[]): { tx: Transaction; balanceMinor: number }[] {
  let running = account.openingBalanceMinor;
  const rows: { tx: Transaction; balanceMinor: number }[] = [];
  for (const tx of [...txs].sort(byOccurred)) {
    if (!appliesTo(account, tx)) continue;
    let touched = false;
    for (const e of txEffects(tx)) {
      if (e.accountId === account.id) {
        running += e.deltaMinor;
        touched = true;
      }
    }
    if (touched) rows.push({ tx, balanceMinor: running });
  }
  return rows;
}

export function touchesAccount(tx: Transaction, accountId: string): boolean {
  return tx.accountId === accountId || tx.toAccountId === accountId;
}
