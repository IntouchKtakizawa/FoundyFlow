/**
 * LocalStore: Dexie / IndexedDB backend used for local-only mode (when cloud
 * sync is not configured) and for the separate demo database.
 *
 * Schema history (migrations run automatically on open):
 *   v1  accounts, transactions, categories, rules, budgets, recurring,
 *       reconciliations, settings
 *   v2  + findingStates, auditLog; transactions gain `rev` and `tags`
 *       (backfilled) and an importFingerprint index for duplicate-import checks
 *   v3  + goals, templates (additive; no existing rows change)
 */
import Dexie, { type Table, liveQuery } from 'dexie';
import { COLLECTION_NAMES, type CollectionName, type EntityOf, safeParseEntity } from '../types/schemas';
import {
  AUDIT_LOG_LIVE_LIMIT,
  ConcurrentEditError,
  type DataStore,
  EMPTY_SNAPSHOT,
  type FullExport,
  type LedgerSnapshot,
  type StoreMode,
  type SyncState,
  type WriteOp,
} from './types';

export const LOCAL_DB_NAME = 'foundyledger-local';
export const DEMO_DB_NAME = 'foundyledger-demo';

type Row = Record<string, unknown> & { id: string };

export const SCHEMA_V1: Record<string, string> = {
  accounts: 'id, archived',
  transactions: 'id, occurredAt, accountId, toAccountId, type, categoryId',
  categories: 'id, kind',
  rules: 'id',
  budgets: 'id',
  recurring: 'id',
  reconciliations: 'id, accountId, asOf',
  settings: 'id',
};

export const SCHEMA_V2: Record<string, string> = {
  ...SCHEMA_V1,
  transactions: 'id, occurredAt, accountId, toAccountId, type, categoryId, importFingerprint, *tags',
  findingStates: 'id, status',
  auditLog: 'id, at',
};

export const SCHEMA_V3: Record<string, string> = {
  ...SCHEMA_V2,
  goals: 'id',
  templates: 'id',
};

export class LedgerDexie extends Dexie {
  constructor(name: string) {
    super(name);
    this.version(1).stores(SCHEMA_V1);
    this.version(2)
      .stores(SCHEMA_V2)
      .upgrade(async (tx) => {
        await tx
          .table('transactions')
          .toCollection()
          .modify((row: Row) => {
            if (typeof row.rev !== 'number') row.rev = 1;
            if (!Array.isArray(row.tags)) row.tags = [];
          });
        for (const t of ['accounts', 'categories', 'rules', 'budgets', 'recurring', 'reconciliations', 'settings']) {
          await tx
            .table(t)
            .toCollection()
            .modify((row: Row) => {
              if (typeof row.rev !== 'number') row.rev = 1;
            });
        }
      });
    this.version(3).stores(SCHEMA_V3);
  }

  t(name: CollectionName): Table<Row, string> {
    return this.table(name);
  }
}

/** Parse rows, dropping (and reporting) any that fail validation instead of crashing the UI. */
function parseRows<K extends CollectionName>(name: K, rows: Row[]): EntityOf<K>[] {
  const out: EntityOf<K>[] = [];
  for (const row of rows) {
    const r = safeParseEntity(name, row);
    if (r.ok) out.push(r.value);
    else console.warn(`[FoundyFlow] Skipped an invalid ${name} record (${row.id}).`);
  }
  return out;
}

export class LocalStore implements DataStore {
  readonly db: LedgerDexie;
  private snapshot: LedgerSnapshot = EMPTY_SNAPSHOT;
  private listeners = new Set<() => void>();
  private syncListeners = new Set<() => void>();
  private sub: { unsubscribe(): void } | null = null;
  private readonly syncState: SyncState = { status: 'local', pendingWrites: 0, lastError: null, conflicts: [] };

  constructor(
    readonly mode: Extract<StoreMode, 'local' | 'demo'>,
    dbName = mode === 'demo' ? DEMO_DB_NAME : LOCAL_DB_NAME,
  ) {
    this.db = new LedgerDexie(dbName);
    this.start();
  }

  private start() {
    const observable = liveQuery(async () => {
      const db = this.db;
      const [accounts, transactions, categories, rules, budgets, recurring, goals, templates, reconciliations, findingStates, auditLog, settings] =
        await Promise.all([
          db.t('accounts').toArray(),
          db.t('transactions').orderBy('occurredAt').reverse().toArray(),
          db.t('categories').toArray(),
          db.t('rules').toArray(),
          db.t('budgets').toArray(),
          db.t('recurring').toArray(),
          db.t('goals').toArray(),
          db.t('templates').toArray(),
          db.t('reconciliations').orderBy('asOf').reverse().toArray(),
          db.t('findingStates').toArray(),
          db.t('auditLog').orderBy('at').reverse().limit(AUDIT_LOG_LIVE_LIMIT).toArray(),
          db.t('settings').get('prefs'),
        ]);
      const parsedSettings = settings ? safeParseEntity('settings', settings) : null;
      const snap: LedgerSnapshot = {
        ready: true,
        accounts: parseRows('accounts', accounts),
        transactions: parseRows('transactions', transactions),
        categories: parseRows('categories', categories),
        rules: parseRows('rules', rules),
        budgets: parseRows('budgets', budgets),
        recurring: parseRows('recurring', recurring),
        goals: parseRows('goals', goals),
        templates: parseRows('templates', templates),
        reconciliations: parseRows('reconciliations', reconciliations),
        findingStates: parseRows('findingStates', findingStates),
        auditLog: parseRows('auditLog', auditLog),
        settings: parsedSettings && parsedSettings.ok ? parsedSettings.value : null,
      };
      return snap;
    });
    this.sub = observable.subscribe({
      next: (snap) => {
        this.snapshot = snap;
        this.listeners.forEach((l) => l());
      },
      error: (err: unknown) => {
        this.syncState.lastError = err instanceof Error ? err.message : 'Database error';
        this.syncState.status = 'error';
        this.syncListeners.forEach((l) => l());
      },
    });
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  getSnapshot() {
    return this.snapshot;
  }
  subscribeSync(listener: () => void) {
    this.syncListeners.add(listener);
    return () => this.syncListeners.delete(listener);
  }
  getSyncState() {
    return this.syncState;
  }

  async commit(ops: WriteOp[]): Promise<void> {
    if (ops.length === 0) return;
    const tables = [...new Set(ops.map((o) => o.collection))].map((c) => this.db.t(c));
    await this.db.transaction('rw', tables, async () => {
      for (const op of ops) {
        const table = this.db.t(op.collection);
        if (op.kind === 'delete') {
          await table.delete(op.id);
          continue;
        }
        const value = op.value as unknown as Row;
        if (op.expectedRev !== undefined) {
          const current = await table.get(value.id);
          const currentRev = current ? (current.rev as number | undefined) ?? null : null;
          if (currentRev !== op.expectedRev) throw new ConcurrentEditError(op.collection, value.id);
        }
        await table.put(value);
      }
    });
  }

  async replace(puts: WriteOp[], deletes: WriteOp[]): Promise<void> {
    await this.commit([...puts, ...deletes]);
  }

  async exportAll(): Promise<FullExport> {
    const out = {} as Record<CollectionName, unknown[]>;
    for (const name of COLLECTION_NAMES) out[name] = parseRows(name, await this.db.t(name).toArray());
    return out as FullExport;
  }

  async clearAll(): Promise<void> {
    await this.db.transaction('rw', COLLECTION_NAMES.map((n) => this.db.t(n)), async () => {
      for (const n of COLLECTION_NAMES) await this.db.t(n).clear();
    });
  }

  dismissConflict() {
    /* Local writes are synchronous with IndexedDB; conflicts surface as errors instead. */
  }

  async dispose(): Promise<void> {
    this.sub?.unsubscribe();
    this.listeners.clear();
    this.syncListeners.clear();
    this.db.close();
  }

  /** Delete the underlying IndexedDB database entirely (used when leaving demo mode). */
  async destroy(): Promise<void> {
    await this.dispose();
    await Dexie.delete(this.db.name);
  }
}
