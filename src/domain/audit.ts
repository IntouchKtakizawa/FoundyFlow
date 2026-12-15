/**
 * Deterministic audit engine. Given the same records it always produces the
 * same findings with the same ids, so review states (resolved, dismissed…)
 * can be stored separately and re-attached on every run.
 *
 * Findings are prompts to check records, not proof of fraud or error.
 */
import type { Account, Category, FindingState, FindingStatus, Reconciliation, Recurring, Transaction } from '../types/schemas';
import { hash53 } from '../lib/id';
import { addDays, dayKey } from '../lib/dates';
import { findDuplicateGroups } from './duplicates';
import { appliesTo, byOccurred, txEffects } from './ledger';
import { occurrencesBetween, occurrenceState } from './recurring';

export const FINDING_TYPES = [
  'duplicate',
  'missing_category',
  'uncategorised_income',
  'large_transaction',
  'inconsistent_transfer',
  'inconsistent_refund',
  'unresolved_discrepancy',
  'invalid_date',
  'missed_recurring',
  'negative_balance',
] as const;
export type FindingType = (typeof FINDING_TYPES)[number];
export type Severity = 'info' | 'warning' | 'critical';

export const FINDING_LABELS: Record<FindingType, string> = {
  duplicate: 'Possible duplicate',
  missing_category: 'Missing category',
  uncategorised_income: 'Uncategorised income',
  large_transaction: 'Unusually large transaction',
  inconsistent_transfer: 'Inconsistent transfer',
  inconsistent_refund: 'Inconsistent refund',
  unresolved_discrepancy: 'Unresolved balance discrepancy',
  invalid_date: 'Date needs checking',
  missed_recurring: 'Possibly missed recurring payment',
  negative_balance: 'Unexpected negative balance',
};

export interface Finding {
  id: string;
  type: FindingType;
  severity: Severity;
  title: string;
  explanation: string;
  recommendedAction: string;
  relatedTransactionIds: string[];
  accountId?: string;
  reconciliationId?: string;
  /** Extra facts for display (already formatted by the caller where needed). */
  facts?: Record<string, number | string>;
}

export interface AuditInput {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  categories: readonly Category[];
  recurring: readonly Recurring[];
  reconciliations: readonly Reconciliation[];
  now: Date;
  timeZone: string;
}

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
const fid = (type: FindingType, ...parts: string[]) => `${type}-${hash53(parts.join('|'))}`;

function median(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export const LARGE_TX_MIN_HISTORY = 10;
export const LARGE_TX_MULTIPLE = 4;

export function runAudit(input: AuditInput): Finding[] {
  const { accounts, transactions: txs, categories, recurring, reconciliations, now, timeZone } = input;
  const findings: Finding[] = [];
  const acctById = new Map(accounts.map((a) => [a.id, a]));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const txById = new Map(txs.map((t) => [t.id, t]));
  const todayKey = dayKey(now, timeZone);

  // 1. Potential duplicates
  for (const group of findDuplicateGroups(txs)) {
    const ids = group.map((t) => t.id).sort();
    findings.push({
      id: fid('duplicate', ...ids),
      type: 'duplicate',
      severity: 'warning',
      title: `${group.length} matching ${group[0]!.type} entries recorded minutes apart`,
      explanation:
        'These transactions have the same account, type, amount and merchant and were recorded within 15 minutes of each other. This can be legitimate (two identical purchases) or an accidental double entry.',
      recommendedAction: 'Compare them with your statement. Delete the extra entry if it was recorded twice; otherwise dismiss this finding.',
      relatedTransactionIds: ids,
      accountId: group[0]!.accountId,
    });
  }

  // 2. Missing categories on expenses (and refunds whose expense has none)
  const missing = txs.filter((t) => {
    if (t.type !== 'expense') return false;
    if (!t.categoryId) return true;
    return !catById.has(t.categoryId);
  });
  if (missing.length) {
    const ids = missing.map((t) => t.id).sort();
    findings.push({
      id: fid('missing_category', ...ids),
      type: 'missing_category',
      severity: 'info',
      title: `${missing.length} expense${missing.length === 1 ? '' : 's'} without a category`,
      explanation: 'Uncategorised expenses appear as “Uncategorised” in analytics and budgets, which makes category totals less accurate.',
      recommendedAction: 'Assign categories (bulk categorisation is available on the Transactions page) or add a merchant rule.',
      relatedTransactionIds: ids,
    });
  }

  // 3. Uncategorised income
  const income = txs.filter((t) => t.type === 'income' && (!t.categoryId || !catById.has(t.categoryId)));
  if (income.length) {
    const ids = income.map((t) => t.id).sort();
    findings.push({
      id: fid('uncategorised_income', ...ids),
      type: 'uncategorised_income',
      severity: 'info',
      title: `${income.length} income entr${income.length === 1 ? 'y' : 'ies'} without a source category`,
      explanation: 'Knowing where income comes from keeps “Income by source” reports accurate.',
      recommendedAction: 'Assign an income category such as Allowance, Freelance or Reimbursements.',
      relatedTransactionIds: ids,
    });
  }

  // 4. Unusually large expenses. Each expense is compared with the most specific
  //    history that has enough entries: its category, else its account, else all
  //    expenses in the currency. Expenses linked to a recurring schedule (rent,
  //    subscriptions) are expected amounts and are never flagged.
  const stats = new Map<string, { med: number; threshold: number; count: number } | null>();
  const groupStats = (key: string, members: () => number[]) => {
    if (!stats.has(key)) {
      const values = members().sort((x, y) => x - y);
      if (values.length < LARGE_TX_MIN_HISTORY) stats.set(key, null);
      else {
        const med = median(values);
        const mad = median(values.map((v) => Math.abs(v - med)).sort((x, y) => x - y));
        stats.set(key, med > 0 ? { med, threshold: Math.max(med * LARGE_TX_MULTIPLE, med + 8 * mad), count: values.length } : null);
      }
    }
    return stats.get(key) ?? null;
  };
  const expenses = txs.filter((t) => t.type === 'expense' && acctById.has(t.accountId));
  const currencyOf = (t: Transaction) => acctById.get(t.accountId)!.currency;
  for (const t of expenses) {
    if (t.recurringId) continue;
    const cur = currencyOf(t);
    const cat = t.categoryId && catById.has(t.categoryId) ? t.categoryId : null;
    const candidates: { label: string; stat: ReturnType<typeof groupStats> }[] = [];
    if (cat)
      candidates.push({
        label: `${catById.get(cat)!.name} expenses`,
        stat: groupStats(`c|${cur}|${cat}`, () => expenses.filter((x) => x.categoryId === cat && currencyOf(x) === cur).map((x) => x.amountMinor)),
      });
    candidates.push({
      label: `expenses from ${acctById.get(t.accountId)!.name}`,
      stat: groupStats(`a|${t.accountId}`, () => expenses.filter((x) => x.accountId === t.accountId).map((x) => x.amountMinor)),
    });
    candidates.push({ label: `${cur} expenses`, stat: groupStats(`$|${cur}`, () => expenses.filter((x) => currencyOf(x) === cur).map((x) => x.amountMinor)) });
    const base = candidates.find((c) => c.stat);
    if (!base?.stat || t.amountMinor <= base.stat.threshold) continue;
    findings.push({
      id: fid('large_transaction', t.id),
      type: 'large_transaction',
      severity: 'info',
      title: `Expense about ${Math.round(t.amountMinor / base.stat.med)}× the typical amount`,
      explanation: `This expense is much larger than the median of your ${base.stat.count} recorded ${base.label}. Large purchases are normal from time to time; this is only a prompt to confirm the amount was entered correctly.`,
      recommendedAction: 'Check the amount and decimal point against your receipt or statement, then mark as reviewed.',
      relatedTransactionIds: [t.id],
      accountId: t.accountId,
      facts: { medianMinor: Math.round(base.stat.med), currency: cur },
    });
  }

  // 5. Inconsistent transfers
  for (const t of txs) {
    if (t.type !== 'transfer') continue;
    const from = acctById.get(t.accountId);
    const to = t.toAccountId ? acctById.get(t.toAccountId) : undefined;
    let problem: string | null = null;
    let severity: Severity = 'critical';
    if (!t.toAccountId) problem = 'The transfer has no destination account, so money leaves one account without arriving anywhere.';
    else if (t.toAccountId === t.accountId) problem = 'The transfer moves money from an account to itself.';
    else if (!from || !to) problem = 'The transfer refers to an account that no longer exists.';
    else if (from.currency !== to.currency && t.toAmountMinor === undefined)
      problem = `The accounts use different currencies (${from.currency} → ${to.currency}) but no converted amount was recorded.`;
    else if (from.currency === to.currency && t.toAmountMinor !== undefined && t.toAmountMinor !== t.amountMinor) {
      problem = 'The amount received differs from the amount sent between two accounts in the same currency.';
      severity = 'warning';
    } else if (from && to && (!appliesTo(from, t) || !appliesTo(to, t))) {
      problem = 'The transfer is dated before one account’s opening balance date, so only one side affects balances.';
      severity = 'warning';
    }
    if (problem) {
      findings.push({
        id: fid('inconsistent_transfer', t.id),
        type: 'inconsistent_transfer',
        severity,
        title: 'Transfer record is inconsistent',
        explanation: problem,
        recommendedAction: 'Edit the transfer so both sides are correct, or delete it if it was entered by mistake.',
        relatedTransactionIds: [t.id],
        accountId: t.accountId,
      });
    }
  }

  // 5b. Refund links
  const refundTotals = new Map<string, number>();
  for (const t of txs) {
    if (t.type !== 'refund' || !t.refundOf) continue;
    refundTotals.set(t.refundOf, (refundTotals.get(t.refundOf) ?? 0) + t.amountMinor);
    const orig = txById.get(t.refundOf);
    if (!orig || orig.type !== 'expense') {
      findings.push({
        id: fid('inconsistent_refund', t.id, 'missing'),
        type: 'inconsistent_refund',
        severity: 'warning',
        title: 'Refund linked to a missing expense',
        explanation: 'This refund points to an expense that was deleted or is not an expense.',
        recommendedAction: 'Edit the refund and link it to the correct original expense, or remove the link.',
        relatedTransactionIds: [t.id],
        accountId: t.accountId,
      });
    }
  }
  for (const [origId, total] of refundTotals) {
    const orig = txById.get(origId);
    if (orig && orig.type === 'expense' && total > orig.amountMinor) {
      const refunds = txs.filter((t) => t.refundOf === origId).map((t) => t.id).sort();
      findings.push({
        id: fid('inconsistent_refund', origId, ...refunds),
        type: 'inconsistent_refund',
        severity: 'warning',
        title: 'Refunds exceed the original expense',
        explanation: 'The refunds linked to this expense add up to more than the amount originally spent.',
        recommendedAction: 'Check the refund amounts and the original expense against your statement.',
        relatedTransactionIds: [origId, ...refunds],
        accountId: orig.accountId,
      });
    }
  }

  // 6. Unresolved balance discrepancies (not superseded by a later matching reconciliation)
  const recsByAccount = new Map<string, Reconciliation[]>();
  for (const r of reconciliations) {
    const list = recsByAccount.get(r.accountId) ?? [];
    list.push(r);
    recsByAccount.set(r.accountId, list);
  }
  for (const list of recsByAccount.values()) {
    list.sort((a, b) => (a.asOf < b.asOf ? -1 : 1));
    list.forEach((r, i) => {
      if (r.status !== 'discrepancy') return;
      const superseded = list.slice(i + 1).some((later) => later.status !== 'discrepancy');
      if (superseded) return;
      findings.push({
        id: fid('unresolved_discrepancy', r.id),
        type: 'unresolved_discrepancy',
        severity: 'critical',
        title: 'Recorded balance does not match the actual balance',
        explanation:
          'At the last reconciliation the balance calculated from your records differed from the balance you entered. Some transactions may be missing, duplicated or have the wrong amount.',
        recommendedAction:
          'Compare your records with your statement for the period, add or correct transactions, then reconcile again. If you cannot find the cause you can record an explicit balance adjustment.',
        relatedTransactionIds: [],
        accountId: r.accountId,
        reconciliationId: r.id,
        facts: { differenceMinor: r.differenceMinor, currency: r.currency },
      });
    });
  }

  // 7. Invalid dates
  const futureLimit = now.getTime() + 24 * 60 * 60 * 1000;
  for (const t of txs) {
    const time = Date.parse(t.occurredAt);
    const acct = acctById.get(t.accountId);
    let problem: string | null = null;
    if (Number.isNaN(time)) problem = 'The date cannot be read.';
    else if (new Date(time).getUTCFullYear() < 2000) problem = 'The date is before the year 2000, which is usually a typing mistake.';
    else if (time > futureLimit) problem = 'The transaction is dated in the future. It already counts towards the current balance.';
    else if (acct && !appliesTo(acct, t))
      problem = 'The transaction is dated before the account’s opening balance date, so it is excluded from the balance.';
    if (problem) {
      findings.push({
        id: fid('invalid_date', t.id, problem.slice(0, 12)),
        type: 'invalid_date',
        severity: 'warning',
        title: 'Transaction date needs checking',
        explanation: problem,
        recommendedAction: 'Correct the date, or adjust the account’s opening balance date if the transaction is genuine.',
        relatedTransactionIds: [t.id],
        accountId: t.accountId,
      });
    }
  }

  // 8. Recurring payments that may have been missed (3-day grace, 90-day lookback)
  for (const rec of recurring) {
    if (!rec.active || !acctById.has(rec.accountId)) continue;
    const from = addDays(todayKey, -90);
    const to = addDays(todayKey, -3);
    if (to < rec.startDate) continue;
    for (const d of occurrencesBetween(rec, from > rec.startDate ? from : rec.startDate, to)) {
      const o = occurrenceState(rec, d, txs, todayKey, timeZone);
      if (o.state !== 'overdue') continue;
      findings.push({
        id: fid('missed_recurring', rec.id, d),
        type: 'missed_recurring',
        severity: 'warning',
        title: `${rec.name} expected on ${d} was not recorded`,
        explanation: `No matching ${rec.kind} was found within ${5} days of the expected date on the scheduled account.`,
        recommendedAction: 'Confirm the payment from the Recurring page if it happened, or skip this occurrence if it did not.',
        relatedTransactionIds: [],
        accountId: rec.accountId,
        facts: { recurringId: rec.id, date: d },
      });
    }
  }

  // 9. Unexpected negative balances (running balance per account)
  for (const acct of accounts) {
    if (acct.type === 'other') continue;
    let running = acct.openingBalanceMinor;
    let firstNegative: Transaction | null = null;
    let lowest = running;
    for (const t of [...txs].sort(byOccurred)) {
      if (!appliesTo(acct, t)) continue;
      let touched = false;
      for (const e of txEffects(t)) {
        if (e.accountId === acct.id) {
          running += e.deltaMinor;
          touched = true;
        }
      }
      if (!touched) continue;
      if (running < 0 && !firstNegative) firstNegative = t;
      if (running < lowest) lowest = running;
    }
    if (firstNegative) {
      findings.push({
        id: fid('negative_balance', acct.id, firstNegative.id),
        type: 'negative_balance',
        severity: acct.type === 'cash' ? 'critical' : 'warning',
        title: `${acct.name} went below zero`,
        explanation:
          acct.type === 'cash'
            ? 'Physical cash cannot be negative, so an income or transfer into this account is probably missing, or an expense was recorded on the wrong account.'
            : 'The recorded balance dropped below zero. This can happen with overdrafts, but often means income or a transfer is missing.',
        recommendedAction: 'Review transactions around the first negative point and check the opening balance.',
        relatedTransactionIds: [firstNegative.id],
        accountId: acct.id,
        facts: { lowestMinor: lowest, currency: acct.currency },
      });
    }
  }

  return findings.sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.type.localeCompare(b.type) || a.id.localeCompare(b.id),
  );
}

export interface ReviewedFinding extends Finding {
  status: FindingStatus;
  detectedAt: string | null;
  note?: string;
  state?: FindingState;
}

/** Attach stored review states. Findings without a state are open. */
export function withStates(findings: readonly Finding[], states: readonly FindingState[]): ReviewedFinding[] {
  const byId = new Map(states.map((s) => [s.id, s]));
  return findings.map((f) => {
    const s = byId.get(f.id);
    return { ...f, status: s?.status ?? 'open', detectedAt: s?.detectedAt ?? null, note: s?.note, state: s };
  });
}

export function isOutstanding(f: Pick<ReviewedFinding, 'status'>): boolean {
  return f.status === 'open' || f.status === 'reviewed';
}
