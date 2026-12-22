/**
 * LedgerService: every user action that changes data goes through here.
 * It validates with Zod, assigns ids/timestamps/revisions, pairs each change
 * with an audit-log entry, and commits both atomically through the DataStore.
 */
import type { DataStore, FullExport, SyncConflict, WriteOp } from '../db/types';
import {
  type Account,
  type AuditLogEntry,
  type Budget,
  type Category,
  COLLECTION_NAMES,
  type CollectionName,
  type EntityOf,
  type FindingState,
  type FindingStatus,
  type Goal,
  type MerchantRule,
  type Reconciliation,
  type Recurring,
  type Settings,
  type Template,
  type Transaction,
  parseEntity,
} from '../types/schemas';
import { newId } from '../lib/id';
import { CHORE_CATEGORY_ID, defaultCategoryRecords, defaultRuleRecords, defaultSettings } from '../domain/defaults';
import { reconcile } from '../domain/reconciliation';
import type { Finding } from '../domain/audit';

type Meta = 'id' | 'createdAt' | 'updatedAt' | 'rev';
export type TransactionInput = Omit<Transaction, Meta | 'tags'> & { tags?: string[] };
export type AccountInput = Omit<Account, Meta | 'archived' | 'icon' | 'color'> & Partial<Pick<Account, 'archived' | 'icon' | 'color'>>;
export type BudgetInput = Omit<Budget, Meta | 'archived' | 'warnAtPercent'> & Partial<Pick<Budget, 'archived' | 'warnAtPercent'>>;
export type RecurringInput = Omit<Recurring, Meta | 'skippedDates' | 'active'> & Partial<Pick<Recurring, 'skippedDates' | 'active'>>;
export type GoalInput = Omit<Goal, Meta | 'archived' | 'savedMinor'> & Partial<Pick<Goal, 'archived' | 'savedMinor'>>;
export type TemplateInput = Omit<Template, Meta>;
export type CategoryInput = Pick<Category, 'name' | 'kind'> & Partial<Pick<Category, 'icon' | 'color'>>;
export type RuleInput = Pick<MerchantRule, 'pattern' | 'categoryId'> & Partial<Pick<MerchantRule, 'match' | 'priority' | 'active'>>;

const now = () => new Date().toISOString();
const snapshot = (v: unknown) => {
  const s = JSON.stringify(v);
  return s.length > 20_000 ? `${s.slice(0, 19_980)}…(truncated)` : s;
};

/** Remove undefined keys and empty optional strings so stored documents stay clean. */
function clean<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (typeof v === 'string' && v.trim() === '' && k !== 'name' && k !== 'pattern' && k !== 'summary') continue;
    out[k] = v;
  }
  return out as T;
}

function normaliseInstant(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date');
  return d.toISOString();
}

/** Stores being wiped: seeding must not write defaults back into them. */
const resetting = new WeakSet<DataStore>();

export class LedgerService {
  constructor(readonly store: DataStore) {}

  // ----------------------------------------------------------- primitives
  private put<K extends CollectionName>(collection: K, value: unknown, expectedRev?: number | null): WriteOp {
    const parsed = parseEntity(collection, value);
    return { kind: 'put', collection, value: parsed as EntityOf<CollectionName>, expectedRev };
  }

  private log(kind: AuditLogEntry['kind'], summary: string, entityId?: string, before?: unknown, after?: unknown): WriteOp {
    const entry: AuditLogEntry = clean({
      id: newId('log'),
      at: now(),
      kind,
      entityId,
      summary: summary.slice(0, 300),
      before: before === undefined ? undefined : snapshot(before),
      after: after === undefined ? undefined : snapshot(after),
    });
    return this.put('auditLog', entry);
  }

  private created<T>(fields: T, prefix: string): T & { id: string; createdAt: string; updatedAt: string; rev: number } {
    const t = now();
    return { ...fields, id: newId(prefix), createdAt: t, updatedAt: t, rev: 1 };
  }

  private updated<T extends { rev: number }>(before: T, patch: Partial<T>): T {
    return { ...before, ...patch, updatedAt: now(), rev: before.rev + 1 } as T;
  }

  // -------------------------------------------------------------- seeding
  /** Seed new stores and add the Chore category to existing stores. */
  async ensureSeeded(): Promise<void> {
    const snap = this.store.getSnapshot();
    if (!snap.ready || resetting.has(this.store)) return;
    const t = now();
    const haveCats = new Set(snap.categories.map((c) => c.id));
    const ops: WriteOp[] = [];
    for (const category of defaultCategoryRecords(t)) {
      if (snap.settings && category.id !== CHORE_CATEGORY_ID) continue;
      if (!haveCats.has(category.id)) ops.push(this.put('categories', category, null));
    }
    if (!snap.settings) {
      ops.push(this.put('settings', defaultSettings(t), null));
      const haveRules = new Set(snap.rules.map((r) => r.id));
      for (const r of defaultRuleRecords(t)) if (!haveRules.has(r.id)) ops.push(this.put('rules', r));
    }
    if (ops.length) await this.store.commit(ops);
  }

  async updateSettings(before: Settings, patch: Partial<Omit<Settings, 'id' | 'rev' | 'updatedAt'>>): Promise<void> {
    const next = { ...before, ...patch, updatedAt: now(), rev: before.rev + 1 };
    await this.store.commit([this.put('settings', clean(next), before.rev)]);
  }

  // ------------------------------------------------------------- accounts
  async createAccount(input: AccountInput): Promise<Account> {
    const value = parseEntity('accounts', clean(this.created({ ...input, openingDate: normaliseInstant(input.openingDate) }, 'acc')));
    await this.store.commit([this.put('accounts', value, null), this.log('account.create', `Created account “${value.name}”`, value.id, undefined, value)]);
    return value;
  }

  async updateAccount(before: Account, patch: Partial<AccountInput>): Promise<Account> {
    const next = parseEntity(
      'accounts',
      clean(this.updated(before, { ...patch, ...(patch.openingDate ? { openingDate: normaliseInstant(patch.openingDate) } : {}) })),
    );
    if (next.currency !== before.currency) throw new Error('An account’s currency cannot change once created. Create a new account instead.');
    const verb = patch.archived === true ? 'Archived' : patch.archived === false ? 'Restored' : 'Updated';
    await this.store.commit([
      this.put('accounts', next, before.rev),
      this.log('account.update', `${verb} account “${next.name}”`, next.id, before, next),
    ]);
    return next;
  }

  /** Accounts with history cannot be deleted (archive them instead). */
  async deleteAccount(account: Account, transactions: readonly Transaction[]): Promise<void> {
    const used = transactions.some((t) => t.accountId === account.id || t.toAccountId === account.id);
    if (used) throw new Error('This account has transactions. Archive it instead so its history is kept.');
    await this.store.commit([
      { kind: 'delete', collection: 'accounts', id: account.id },
      this.log('account.delete', `Deleted account “${account.name}”`, account.id, account, undefined),
    ]);
  }

  // --------------------------------------------------------- transactions
  buildTransaction(input: TransactionInput): Transaction {
    return parseEntity(
      'transactions',
      clean(this.created({ ...input, tags: input.tags ?? [], occurredAt: normaliseInstant(input.occurredAt) }, 'tx')),
    );
  }

  async createTransaction(input: TransactionInput): Promise<Transaction> {
    const tx = this.buildTransaction(input);
    await this.store.commit([
      this.put('transactions', tx, null),
      this.log('transaction.create', `Recorded ${tx.type} ${tx.merchant ?? tx.description ?? ''}`.trim(), tx.id, undefined, tx),
    ]);
    return tx;
  }

  async updateTransaction(before: Transaction, patch: Partial<TransactionInput>): Promise<Transaction> {
    const merged: Record<string, unknown> = { ...before, ...patch };
    // Fields explicitly cleared in the patch must be removed, not kept from `before`.
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete merged[k];
    if (patch.occurredAt) merged.occurredAt = normaliseInstant(patch.occurredAt);
    const next = parseEntity('transactions', clean({ ...merged, updatedAt: now(), rev: before.rev + 1 }));
    await this.store.commit([
      this.put('transactions', next, before.rev),
      this.log('transaction.update', `Edited ${next.type} ${next.merchant ?? next.description ?? ''}`.trim(), next.id, before, next),
    ]);
    return next;
  }

  async deleteTransactions(txs: readonly Transaction[]): Promise<void> {
    const ops: WriteOp[] = [];
    for (const tx of txs) {
      ops.push({ kind: 'delete', collection: 'transactions', id: tx.id });
      ops.push(this.log('transaction.delete', `Deleted ${tx.type} ${tx.merchant ?? tx.description ?? ''}`.trim(), tx.id, tx, undefined));
    }
    await this.store.commit(ops);
  }

  /** Undo a deletion by writing the exact records back (same ids, so no duplicates). */
  async restoreTransactions(txs: readonly Transaction[]): Promise<void> {
    const ops: WriteOp[] = [];
    for (const tx of txs) {
      const restored = { ...tx, rev: 1, updatedAt: now() };
      ops.push(this.put('transactions', restored, null));
      ops.push(this.log('transaction.create', `Restored ${tx.type} ${tx.merchant ?? tx.description ?? ''} (undo)`.trim(), tx.id, undefined, restored));
    }
    await this.store.commit(ops);
  }

  async bulkCategorise(txs: readonly Transaction[], categoryId: string | undefined): Promise<void> {
    const ops: WriteOp[] = [];
    for (const tx of txs) {
      if (tx.type === 'transfer' || tx.type === 'adjustment') continue;
      const next: Record<string, unknown> = { ...tx, updatedAt: now(), rev: tx.rev + 1 };
      if (categoryId) next.categoryId = categoryId;
      else delete next.categoryId;
      ops.push(this.put('transactions', next, tx.rev));
      ops.push(this.log('transaction.update', `Bulk categorised ${tx.merchant ?? tx.description ?? tx.type}`, tx.id, { categoryId: tx.categoryId }, { categoryId }));
    }
    await this.store.commit(ops);
  }

  /** Import validated, de-duplicated transactions in one logical operation. */
  async importTransactions(txs: readonly Transaction[], sourceName: string): Promise<void> {
    const ops: WriteOp[] = txs.map((t) => this.put('transactions', t, null));
    ops.push(this.log('data.import', `Imported ${txs.length} transactions from ${sourceName}`.slice(0, 300)));
    await this.store.commit(ops);
  }

  // ---------------------------------------------------- categories & rules
  async saveCategory(input: CategoryInput, before?: Category): Promise<Category> {
    const value = before
      ? parseEntity('categories', clean(this.updated(before, input)))
      : parseEntity('categories', clean(this.created({ ...input, archived: false, builtin: false }, 'cat')));
    await this.store.commit([this.put('categories', value, before ? before.rev : null)]);
    return value;
  }

  async setCategoryArchived(category: Category, archived: boolean): Promise<void> {
    await this.store.commit([this.put('categories', this.updated(category, { archived }), category.rev)]);
  }

  async saveRule(input: RuleInput, before?: MerchantRule): Promise<MerchantRule> {
    const value = before
      ? parseEntity('rules', clean(this.updated(before, input)))
      : parseEntity('rules', clean(this.created({ match: 'contains', priority: 200, active: true, builtin: false, ...input }, 'rule')));
    await this.store.commit([this.put('rules', value, before ? before.rev : null)]);
    return value;
  }

  async deleteRule(rule: MerchantRule): Promise<void> {
    await this.store.commit([{ kind: 'delete', collection: 'rules', id: rule.id }]);
  }

  // -------------------------------------------------------------- budgets
  async saveBudget(input: BudgetInput, before?: Budget): Promise<Budget> {
    const value = before
      ? parseEntity('budgets', clean(this.updated(before, input)))
      : parseEntity('budgets', clean(this.created({ warnAtPercent: 80, archived: false, ...input }, 'bud')));
    await this.store.commit([this.put('budgets', value, before ? before.rev : null)]);
    return value;
  }

  async setBudgetArchived(budget: Budget, archived: boolean): Promise<void> {
    await this.store.commit([this.put('budgets', this.updated(budget, { archived }), budget.rev)]);
  }

  async deleteBudget(budget: Budget): Promise<void> {
    await this.store.commit([{ kind: 'delete', collection: 'budgets', id: budget.id }]);
  }

  // ------------------------------------------------------------ recurring
  async saveRecurring(input: RecurringInput, before?: Recurring): Promise<Recurring> {
    const value = before
      ? parseEntity('recurring', clean(this.updated(before, input)))
      : parseEntity('recurring', clean(this.created({ skippedDates: [], active: true, ...input }, 'rec')));
    await this.store.commit([this.put('recurring', value, before ? before.rev : null)]);
    return value;
  }

  async deleteRecurring(rec: Recurring): Promise<void> {
    await this.store.commit([{ kind: 'delete', collection: 'recurring', id: rec.id }]);
  }

  async skipOccurrence(rec: Recurring, date: string, skip = true): Promise<void> {
    const skippedDates = skip ? [...new Set([...rec.skippedDates, date])].sort() : rec.skippedDates.filter((d) => d !== date);
    await this.store.commit([this.put('recurring', this.updated(rec, { skippedDates }), rec.rev)]);
  }

  // ---------------------------------------------------------------- goals
  async saveGoal(input: GoalInput, before?: Goal): Promise<Goal> {
    const value = before
      ? parseEntity('goals', clean(this.updated(before, input)))
      : parseEntity('goals', clean(this.created({ savedMinor: 0, archived: false, ...input }, 'goal')));
    await this.store.commit([this.put('goals', value, before ? before.rev : null)]);
    return value;
  }

  /** Add to (or, with a negative amount, take from) a goal. Progress never goes below zero. */
  async contributeToGoal(goal: Goal, deltaMinor: number): Promise<Goal> {
    const next = parseEntity('goals', this.updated(goal, { savedMinor: Math.max(0, goal.savedMinor + deltaMinor) }));
    await this.store.commit([this.put('goals', next, goal.rev)]);
    return next;
  }

  async deleteGoal(goal: Goal): Promise<void> {
    await this.store.commit([{ kind: 'delete', collection: 'goals', id: goal.id }]);
  }

  // ------------------------------------------------------------ templates
  async saveTemplate(input: TemplateInput, before?: Template): Promise<Template> {
    const value = before
      ? parseEntity('templates', clean({ ...input, id: before.id, createdAt: before.createdAt, updatedAt: now(), rev: before.rev + 1 }))
      : parseEntity('templates', clean(this.created(input, 'tpl')));
    await this.store.commit([this.put('templates', value, before ? before.rev : null)]);
    return value;
  }

  async deleteTemplate(template: Template): Promise<void> {
    await this.store.commit([{ kind: 'delete', collection: 'templates', id: template.id }]);
  }

  // ------------------------------------------------------- reconciliation
  async reconcileAccount(
    account: Account,
    txs: readonly Transaction[],
    asOf: string,
    actualMinor: number,
    note?: string,
  ): Promise<Reconciliation> {
    const at = normaliseInstant(asOf);
    const result = reconcile(account, txs, new Date(at), actualMinor);
    const value = parseEntity(
      'reconciliations',
      clean(
        this.created(
          {
            accountId: account.id,
            currency: account.currency,
            asOf: at,
            actualMinor,
            breakdown: result.breakdown,
            differenceMinor: result.differenceMinor,
            status: result.status,
            note,
          },
          'rcn',
        ),
      ),
    );
    await this.store.commit([
      this.put('reconciliations', value, null),
      this.log(
        'reconciliation.create',
        `Reconciled “${account.name}”: ${result.status === 'matched' ? 'balances match' : 'discrepancy found'}`,
        value.id,
        undefined,
        value,
      ),
    ]);
    return value;
  }

  /** Mark a discrepancy as resolved with an explanation. Never creates transactions. */
  async resolveReconciliation(rec: Reconciliation, note: string): Promise<void> {
    const next = this.updated(rec, { status: 'resolved', note, resolvedAt: now() });
    await this.store.commit([
      this.put('reconciliations', next, rec.rev),
      this.log('reconciliation.update', 'Marked a reconciliation discrepancy as resolved', rec.id, rec, next),
    ]);
  }

  // ---------------------------------------------------------------- audit
  /** Persist first-detection dates for new findings (one write per new finding). */
  async recordDetections(findings: readonly Finding[], states: readonly FindingState[]): Promise<void> {
    const known = new Set(states.map((s) => s.id));
    const t = now();
    const ops: WriteOp[] = findings
      .filter((f) => !known.has(f.id))
      .map((f) =>
        this.put(
          'findingStates',
          { id: f.id, findingType: f.type, status: 'open', detectedAt: t, createdAt: t, updatedAt: t, rev: 1 } satisfies FindingState,
          null,
        ),
      );
    if (ops.length) await this.store.commit(ops);
  }

  async setFindingStatus(finding: Finding, status: FindingStatus, state: FindingState | undefined, note?: string): Promise<void> {
    const t = now();
    const next: FindingState = state
      ? clean({ ...state, status, note: note ?? state.note, updatedAt: t, rev: state.rev + 1 })
      : clean({ id: finding.id, findingType: finding.type, status, detectedAt: t, note, createdAt: t, updatedAt: t, rev: 1 });
    await this.store.commit([
      this.put('findingStates', next, state ? state.rev : null),
      this.log('finding.update', `Marked finding “${finding.title}” as ${status}`.slice(0, 300), finding.id, state ? { status: state.status } : { status: 'open' }, { status, note }),
    ]);
  }

  // ------------------------------------------------------------ conflicts
  /**
   * Re-apply this device's rejected edit on top of the current saved version.
   * The user has seen both versions and chose theirs; the write is still validated
   * and still guarded by the current rev, so a newer concurrent edit is never lost silently.
   */
  async reapplyConflict(conflict: SyncConflict, current: { rev: number } | undefined): Promise<void> {
    if (conflict.collection === 'auditLog') throw new Error('History entries cannot be re-applied.');
    const attempted = conflict.attempted as Record<string, unknown>;
    const value = { ...attempted, rev: (current?.rev ?? 0) + 1, updatedAt: now() };
    const ops: WriteOp[] = [this.put(conflict.collection, value, current ? current.rev : null)];
    const logKind = ({ transactions: 'transaction.update', accounts: 'account.update', reconciliations: 'reconciliation.update' } as const)[
      conflict.collection as 'transactions' | 'accounts' | 'reconciliations'
    ];
    if (logKind) ops.push(this.log(logKind, 'Re-applied an edit that had been rejected by a sync conflict', conflict.entityId, current, value));
    await this.store.commit(ops);
    this.store.dismissConflict(conflict.id);
  }

  // ------------------------------------------------------ backup & reset
  /**
   * Replace all data with a validated backup. Destructive: callers must confirm first.
   *
   * Records are overwritten in place and only the leftovers are deleted, so the ledger is never
   * empty in between (nothing re-seeds it, and a failure cannot lose everything). Local mode applies
   * this in one transaction. Cloud rules need `rev` to move forward from the stored value, and the
   * history log is immutable, so existing log entries are left as they are.
   */
  async restoreBackup(data: FullExport): Promise<void> {
    const current = await this.store.exportAll(true);
    const puts: WriteOp[] = [];
    const deletes: WriteOp[] = [];
    for (const name of COLLECTION_NAMES) {
      const stored = new Map((current[name] as { id: string; rev?: number }[]).map((r) => [r.id, r]));
      for (const row of data[name] as { id: string; rev?: number }[]) {
        const old = stored.get(row.id);
        stored.delete(row.id);
        if (name === 'auditLog' && old) continue;
        puts.push(this.put(name, old?.rev ? { ...row, rev: old.rev + 1 } : row));
      }
      // A backup without preferences keeps the current ones.
      if (name === 'settings') continue;
      for (const id of stored.keys()) deletes.push({ kind: 'delete', collection: name, id });
    }
    const note = this.log('data.restore', `Restored a backup (${data.transactions.length} transactions, ${data.accounts.length} accounts)`);
    // Finding states go first: the audit pass runs on the half-restored ledger between cloud batches,
    // and would otherwise create the same states itself and get the restore rejected.
    puts.sort((a, b) => Number(b.collection === 'findingStates') - Number(a.collection === 'findingStates'));
    await this.store.replace([...puts, note], deletes);
  }

  async resetAll(): Promise<void> {
    resetting.add(this.store);
    try {
      await this.store.clearAll();
    } catch (e) {
      resetting.delete(this.store);
      throw e;
    }
  }
}
