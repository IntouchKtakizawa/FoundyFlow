/**
 * Storage contract shared by every backend. The UI and services never import
 * Dexie or Firebase directly; they talk to a DataStore.
 *
 *  - LocalStore (Dexie / IndexedDB): local-only mode and the separate demo database.
 *  - CloudStore (Cloud Firestore with persistent offline cache): signed-in mode.
 *
 * Exactly one store is active at a time, so there is a single source of truth.
 */
import type {
  Account,
  AuditLogEntry,
  Budget,
  Category,
  CollectionName,
  EntityOf,
  FindingState,
  Goal,
  MerchantRule,
  Reconciliation,
  Recurring,
  Settings,
  Template,
  Transaction,
} from '../types/schemas';

export type StoreMode = 'local' | 'demo' | 'cloud';

export interface LedgerSnapshot {
  ready: boolean;
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  rules: MerchantRule[];
  budgets: Budget[];
  recurring: Recurring[];
  goals: Goal[];
  templates: Template[];
  reconciliations: Reconciliation[];
  findingStates: FindingState[];
  /** Most recent entries only (bounded). Use DataStore.exportAll() for the full log. */
  auditLog: AuditLogEntry[];
  settings: Settings | null;
}

export const AUDIT_LOG_LIVE_LIMIT = 300;

export type SyncStatus = 'local' | 'synced' | 'syncing' | 'offline' | 'error';

export interface SyncConflict {
  id: string;
  collection: CollectionName;
  entityId: string;
  /** The value this device tried to write. */
  attempted: unknown;
  reason: string;
  at: string;
}

export interface SyncState {
  status: SyncStatus;
  pendingWrites: number;
  lastError: string | null;
  conflicts: SyncConflict[];
}

/** One write inside an atomic batch. Values are validated before they reach the store. */
export type WriteOp =
  | { kind: 'put'; collection: CollectionName; value: EntityOf<CollectionName>; expectedRev?: number | null }
  | { kind: 'delete'; collection: CollectionName; id: string };

export type FullExport = { [K in CollectionName]: EntityOf<K>[] };

export interface DataStore {
  readonly mode: StoreMode;
  subscribe(listener: () => void): () => void;
  getSnapshot(): LedgerSnapshot;
  subscribeSync(listener: () => void): () => void;
  getSyncState(): SyncState;
  /**
   * Apply writes atomically. Resolves once the change is applied locally
   * (committed to IndexedDB, or queued in Firestore's local cache). Server
   * acknowledgement is tracked separately through SyncState so the UI never
   * blocks on network round trips.
   */
  commit(ops: WriteOp[]): Promise<void>;
  /**
   * Read every record, including the full audit log (used for backups and reports).
   * With `fromServer`, fail instead of answering from the offline cache.
   */
  exportAll(fromServer?: boolean): Promise<FullExport>;
  /**
   * Write `puts`, then remove `deletes` (used by restore). Unlike `commit`, this resolves only once
   * the data is durably stored, and nothing is removed unless every put was accepted.
   */
  replace(puts: WriteOp[], deletes: WriteOp[]): Promise<void>;
  /** Delete every record owned by this store. */
  clearAll(): Promise<void>;
  dismissConflict(id: string): void;
  dispose(): Promise<void>;
}

export const EMPTY_SNAPSHOT: LedgerSnapshot = {
  ready: false,
  accounts: [],
  transactions: [],
  categories: [],
  rules: [],
  budgets: [],
  recurring: [],
  goals: [],
  templates: [],
  reconciliations: [],
  findingStates: [],
  auditLog: [],
  settings: null,
};

export class ConcurrentEditError extends Error {
  constructor(
    public readonly collection: CollectionName,
    public readonly entityId: string,
  ) {
    super('This record was changed elsewhere since you opened it. Reload it and try again.');
    this.name = 'ConcurrentEditError';
  }
}
