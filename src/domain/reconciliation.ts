/**
 * Balance reconciliation: compare the ledger's expected balance with the
 * balance the user reads from their bank app, wallet or cash count.
 * Never creates transactions to force a match.
 */
import type { Account, ReconciliationBreakdown, Transaction } from '../types/schemas';
import { appliesTo } from './ledger';

export function computeBreakdown(account: Account, txs: readonly Transaction[], asOf: Date): ReconciliationBreakdown {
  const limit = asOf.getTime();
  const b: ReconciliationBreakdown = {
    openingBalanceMinor: account.openingBalanceMinor,
    incomeMinor: 0,
    expenseMinor: 0,
    transfersInMinor: 0,
    transfersOutMinor: 0,
    refundsMinor: 0,
    adjustmentsMinor: 0,
    expectedMinor: 0,
    transactionCount: 0,
  };
  for (const tx of txs) {
    if (Date.parse(tx.occurredAt) > limit || !appliesTo(account, tx)) continue;
    const isSource = tx.accountId === account.id;
    const isDest = tx.type === 'transfer' && tx.toAccountId === account.id;
    if (!isSource && !isDest) continue;
    b.transactionCount += 1;
    switch (tx.type) {
      case 'income':
        b.incomeMinor += tx.amountMinor;
        break;
      case 'expense':
        b.expenseMinor += tx.amountMinor;
        break;
      case 'refund':
        b.refundsMinor += tx.amountMinor;
        break;
      case 'adjustment':
        b.adjustmentsMinor += tx.amountMinor;
        break;
      case 'transfer':
        if (isSource) b.transfersOutMinor += tx.amountMinor;
        if (isDest) b.transfersInMinor += tx.toAmountMinor ?? tx.amountMinor;
        break;
    }
  }
  b.expectedMinor =
    b.openingBalanceMinor +
    b.incomeMinor -
    b.expenseMinor +
    b.transfersInMinor -
    b.transfersOutMinor +
    b.refundsMinor +
    b.adjustmentsMinor;
  if (!Number.isSafeInteger(b.expectedMinor)) throw new RangeError('Expected balance exceeds safe integer range');
  return b;
}

export interface ReconciliationResult {
  breakdown: ReconciliationBreakdown;
  actualMinor: number;
  differenceMinor: number;
  status: 'matched' | 'discrepancy';
}

/** difference = actual − expected. Positive: more money than recorded (missing income?). */
export function reconcile(account: Account, txs: readonly Transaction[], asOf: Date, actualMinor: number): ReconciliationResult {
  const breakdown = computeBreakdown(account, txs, asOf);
  const differenceMinor = actualMinor - breakdown.expectedMinor;
  return { breakdown, actualMinor, differenceMinor, status: differenceMinor === 0 ? 'matched' : 'discrepancy' };
}
