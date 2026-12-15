/** Synthetic fixtures only. Never put real financial data in tests. */
import type { Account, Category, Recurring, Transaction } from '../../src/types/schemas';
import { parseEntity } from '../../src/types/schemas';

let seq = 0;
const T0 = '2026-01-01T00:00:00.000Z';

export function account(over: Partial<Account> = {}): Account {
  seq++;
  return parseEntity('accounts', {
    id: `acc-${seq}`,
    name: `Account ${seq}`,
    type: 'bank',
    currency: 'THB',
    openingBalanceMinor: 0,
    openingDate: '2026-01-01T00:00:00.000Z',
    createdAt: T0,
    updatedAt: T0,
    rev: 1,
    ...over,
  });
}

export function tx(over: Partial<Transaction> & Pick<Transaction, 'type' | 'amountMinor' | 'accountId'>): Transaction {
  seq++;
  return parseEntity('transactions', {
    id: `tx-${seq}`,
    occurredAt: '2026-03-10T05:00:00.000Z',
    createdAt: T0,
    updatedAt: T0,
    rev: 1,
    tags: [],
    ...over,
  });
}

export function category(over: Partial<Category> & Pick<Category, 'id' | 'name' | 'kind'>): Category {
  return parseEntity('categories', { createdAt: T0, updatedAt: T0, rev: 1, ...over });
}

export function recurring(over: Partial<Recurring> & Pick<Recurring, 'accountId'>): Recurring {
  seq++;
  return parseEntity('recurring', {
    id: `rec-${seq}`,
    name: 'Spotify',
    kind: 'expense',
    amountMinor: 12900,
    merchant: 'Spotify',
    frequency: 'monthly',
    startDate: '2026-01-15',
    createdAt: T0,
    updatedAt: T0,
    rev: 1,
    ...over,
  });
}
