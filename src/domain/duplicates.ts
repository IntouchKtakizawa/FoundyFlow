/**
 * Duplicate detection: same account, type, amount, counterparty and destination,
 * recorded close together. Candidates only; the user decides.
 *
 * Windows are deliberately short. Routine repeats (the same BTS fare every morning,
 * the same lunch every day) are normal and must not be reported. Accidental double
 * entry and re-imported rows land within minutes of each other or at the identical
 * timestamp, so a 15-minute window catches them in the Audit Centre. The editor
 * warns over a slightly longer 2-hour window because the user is right there to
 * answer "Save anyway".
 */
import type { Transaction } from '../types/schemas';
import { normaliseMerchant } from './analytics';

export const DUPLICATE_WINDOW_MS = 15 * 60 * 1000;
export const EDITOR_DUPLICATE_WINDOW_MS = 2 * 60 * 60 * 1000;

function dupKey(tx: Pick<Transaction, 'accountId' | 'type' | 'amountMinor' | 'toAccountId' | 'merchant' | 'description'>): string {
  const who = normaliseMerchant(tx.merchant) || normaliseMerchant(tx.description);
  return [tx.accountId, tx.type, tx.amountMinor, tx.toAccountId ?? '', who].join('|');
}

/** Groups (size ≥ 2) of likely duplicate transactions. */
export function findDuplicateGroups(txs: readonly Transaction[]): Transaction[][] {
  const buckets = new Map<string, Transaction[]>();
  for (const tx of txs) {
    const k = dupKey(tx);
    const list = buckets.get(k);
    if (list) list.push(tx);
    else buckets.set(k, [tx]);
  }
  const groups: Transaction[][] = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt));
    let current: Transaction[] = [list[0]!];
    for (let i = 1; i < list.length; i++) {
      const tx = list[i]!;
      const prev = current[current.length - 1]!;
      if (Date.parse(tx.occurredAt) - Date.parse(prev.occurredAt) <= DUPLICATE_WINDOW_MS) current.push(tx);
      else {
        if (current.length > 1) groups.push(current);
        current = [tx];
      }
    }
    if (current.length > 1) groups.push(current);
  }
  return groups;
}

/** Existing transactions that a new/edited transaction would duplicate. */
export function possibleDuplicatesOf(
  candidate: Pick<Transaction, 'id' | 'accountId' | 'type' | 'amountMinor' | 'toAccountId' | 'merchant' | 'description' | 'occurredAt'>,
  txs: readonly Transaction[],
  windowMs = EDITOR_DUPLICATE_WINDOW_MS,
): Transaction[] {
  const k = dupKey(candidate);
  const t = Date.parse(candidate.occurredAt);
  return txs.filter(
    (tx) => tx.id !== candidate.id && dupKey(tx) === k && Math.abs(Date.parse(tx.occurredAt) - t) <= windowMs,
  );
}
