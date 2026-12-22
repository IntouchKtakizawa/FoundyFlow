/**
 * CloudStore: Cloud Firestore backend for signed-in users.
 *
 * Layout: users/{uid}/{collection}/{docId}. Firestore's persistent local cache
 * is the only local copy (no parallel Dexie database), so there is one source
 * of truth. Writes are applied to the cache immediately and queued for the
 * server; the UI never waits on the network. Server rejections (validation or
 * a stale `rev` from a concurrent edit on another device) are captured as
 * conflicts instead of being silently lost.
 */
import {
  type DocumentData,
  type Firestore,
  type QuerySnapshot,
  collection,
  doc,
  getDocsFromCache,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  writeBatch,
} from 'firebase/firestore';
import { COLLECTION_NAMES, type CollectionName, type EntityOf, safeParseEntity } from '../types/schemas';
import {
  AUDIT_LOG_LIVE_LIMIT,
  ConcurrentEditError,
  type DataStore,
  EMPTY_SNAPSHOT,
  type FullExport,
  type LedgerSnapshot,
  type SyncConflict,
  type SyncState,
  type WriteOp,
} from './types';
import { newId } from '../lib/id';

const BATCH_LIMIT = 450;
/**
 * Collections added after the first release. If the deployed security rules do not cover them yet,
 * the ledger must still open (and delete/export) instead of waiting forever for them.
 */
const OPTIONAL_COLLECTIONS: ReadonlySet<CollectionName> = new Set(['goals', 'templates']);

type Meta = { fromCache: boolean; hasPendingWrites: boolean; received: boolean };

export class CloudStore implements DataStore {
  readonly mode = 'cloud' as const;
  private data = new Map<CollectionName, Map<string, unknown>>();
  private meta = new Map<CollectionName, Meta>();
  private unsubs: (() => void)[] = [];
  private snapshot: LedgerSnapshot = EMPTY_SNAPSHOT;
  private listeners = new Set<() => void>();
  private syncListeners = new Set<() => void>();
  private pendingCommits = 0;
  /** A failed listener never delivers again, so its error stays until the store is replaced. */
  private listenerErrors = new Map<CollectionName, string>();
  private conflicts: SyncConflict[] = [];
  private syncState: SyncState = { status: 'syncing', pendingWrites: 0, lastError: null, conflicts: [] };
  private online = typeof navigator === 'undefined' || navigator.onLine !== false;
  private rebuildQueued = false;

  constructor(
    private readonly db: Firestore,
    readonly uid: string,
  ) {
    for (const name of COLLECTION_NAMES) {
      this.data.set(name, new Map());
      this.meta.set(name, { fromCache: true, hasPendingWrites: false, received: false });
      const ref = collection(db, 'users', uid, name);
      const q = name === 'auditLog' ? query(ref, orderBy('at', 'desc'), limit(AUDIT_LOG_LIVE_LIMIT)) : ref;
      this.unsubs.push(
        onSnapshot(
          q,
          { includeMetadataChanges: true },
          (snap) => this.onCollection(name, snap),
          (err) => {
            this.listenerErrors.set(name, err.code === 'permission-denied' ? 'Access denied by the server. Try signing out and in again.' : err.message);
            if (OPTIONAL_COLLECTIONS.has(name)) {
              this.meta.set(name, { fromCache: false, hasPendingWrites: false, received: true });
              this.queueRebuild();
            }
            this.emitSync();
          },
        ),
      );
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onNetwork);
      window.addEventListener('offline', this.onNetwork);
    }
  }

  private onNetwork = () => {
    this.online = navigator.onLine !== false;
    this.emitSync();
  };

  private onCollection(name: CollectionName, snap: QuerySnapshot<DocumentData>) {
    const map = this.data.get(name)!;
    if (snap.docChanges().length || !this.meta.get(name)!.received) {
      map.clear();
      snap.forEach((d) => map.set(d.id, d.data()));
    }
    this.meta.set(name, { fromCache: snap.metadata.fromCache, hasPendingWrites: snap.metadata.hasPendingWrites, received: true });
    this.queueRebuild();
    this.emitSync();
  }

  private queueRebuild() {
    if (this.rebuildQueued) return;
    this.rebuildQueued = true;
    queueMicrotask(() => {
      this.rebuildQueued = false;
      this.rebuild();
    });
  }

  private parsed<K extends CollectionName>(name: K): EntityOf<K>[] {
    const out: EntityOf<K>[] = [];
    for (const [id, raw] of this.data.get(name)!) {
      const r = safeParseEntity(name, { ...(raw as object), id });
      if (r.ok) out.push(r.value);
      else console.warn(`[FoundyFlow] Skipped an invalid ${name} record.`);
    }
    return out;
  }

  private rebuild() {
    const allReceived = [...this.meta.values()].every((m) => m.received);
    const settingsMeta = this.meta.get('settings')!;
    // Ready once every listener answered, and settings are confirmed by the server
    // or present in the offline cache. Prevents a fresh offline device from
    // mistaking an empty cache for a brand-new account.
    const settingsKnown = !settingsMeta.fromCache || this.data.get('settings')!.size > 0;
    const settingsList = this.parsed('settings');
    this.snapshot = {
      ready: allReceived && settingsKnown,
      accounts: this.parsed('accounts'),
      transactions: this.parsed('transactions').sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : a.occurredAt > b.occurredAt ? -1 : 0)),
      categories: this.parsed('categories'),
      rules: this.parsed('rules'),
      budgets: this.parsed('budgets'),
      recurring: this.parsed('recurring'),
      goals: this.parsed('goals'),
      templates: this.parsed('templates'),
      reconciliations: this.parsed('reconciliations').sort((a, b) => (a.asOf < b.asOf ? 1 : -1)),
      findingStates: this.parsed('findingStates'),
      auditLog: this.parsed('auditLog').sort((a, b) => (a.at < b.at ? 1 : -1)),
      settings: settingsList.find((s) => s.id === 'prefs') ?? null,
    };
    this.listeners.forEach((l) => l());
  }

  private emitSync() {
    const metas = [...this.meta.values()];
    const pendingInCache = metas.some((m) => m.hasPendingWrites);
    const fromCache = metas.some((m) => m.fromCache);
    let status: SyncState['status'];
    const listenerError = this.listenerErrors.values().next().value ?? null;
    if (listenerError) status = 'error';
    else if (!this.online) status = 'offline';
    else if (this.pendingCommits > 0 || pendingInCache || fromCache) status = 'syncing';
    else status = 'synced';
    if (this.conflicts.length && status === 'synced') status = 'error';
    this.syncState = {
      status,
      pendingWrites: this.pendingCommits,
      lastError: listenerError ?? (this.conflicts.length ? `${this.conflicts.length} change(s) were not saved` : null),
      conflicts: this.conflicts,
    };
    this.syncListeners.forEach((l) => l());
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

  private ref(name: CollectionName, id: string) {
    return doc(this.db, 'users', this.uid, name, id);
  }

  async commit(ops: WriteOp[]): Promise<void> {
    if (!ops.length) return;
    // Optimistic concurrency check against the local cache (the server re-checks `rev` in rules).
    for (const op of ops) {
      if (op.kind !== 'put' || op.expectedRev === undefined) continue;
      const current = this.data.get(op.collection)!.get((op.value as { id: string }).id) as { rev?: number } | undefined;
      const currentRev = current ? (current.rev ?? null) : null;
      if (currentRev !== op.expectedRev) throw new ConcurrentEditError(op.collection, (op.value as { id: string }).id);
    }
    for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
      const chunk = ops.slice(i, i + BATCH_LIMIT);
      const batch = writeBatch(this.db);
      for (const op of chunk) {
        if (op.kind === 'delete') batch.delete(this.ref(op.collection, op.id));
        else {
          const { id, ...fields } = op.value as { id: string } & Record<string, unknown>;
          batch.set(this.ref(op.collection, id), { id, ...fields });
        }
      }
      this.pendingCommits++;
      this.emitSync();
      // Applied to the local cache synchronously; server acknowledgement is tracked, not awaited.
      batch
        .commit()
        .then(() => {
          this.pendingCommits--;
          this.emitSync();
        })
        .catch((err: { code?: string; message?: string }) => {
          this.pendingCommits--;
          const reason =
            err.code === 'permission-denied'
              ? 'The server rejected this change. It may conflict with an edit made on another device, or contain invalid data.'
              : (err.message ?? 'The change could not be saved.');
          for (const op of chunk) {
            if (op.kind !== 'put' || op.collection === 'auditLog') continue;
            this.conflicts = [
              ...this.conflicts,
              { id: newId('conflict'), collection: op.collection, entityId: (op.value as { id: string }).id, attempted: op.value, reason, at: new Date().toISOString() },
            ];
          }
          this.emitSync();
        });
    }
  }

  async replace(puts: WriteOp[], deletes: WriteOp[]): Promise<void> {
    if (!this.online) throw new Error('Connect to the internet to restore into your cloud ledger.');
    const send = async (ops: WriteOp[], failure: string) => {
      for (let i = 0; i < ops.length; i += BATCH_LIMIT) {
        const batch = writeBatch(this.db);
        for (const op of ops.slice(i, i + BATCH_LIMIT)) {
          if (op.kind === 'delete') batch.delete(this.ref(op.collection, op.id));
          else batch.set(this.ref(op.collection, (op.value as { id: string }).id), op.value as DocumentData);
        }
        await batch.commit().catch(() => {
          throw new Error(failure);
        });
      }
    };
    await send(puts, 'The server rejected part of the restore. Nothing was deleted. Reload and try again.');
    await send(deletes, 'The backup was restored, but some older records could not be removed. Run the restore again.');
  }

  private async readFromServer(name: CollectionName): Promise<unknown[]> {
    try {
      const snap = await getDocsFromServer(collection(this.db, 'users', this.uid, name));
      return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    } catch (e) {
      // Rules that predate a collection deny reading it; a restore that needs it then fails on write.
      if (OPTIONAL_COLLECTIONS.has(name) && (e as { code?: string }).code === 'permission-denied') return [];
      throw new Error('Could not read your current data from the server. Check your connection and try again.', { cause: e });
    }
  }

  private async readAll(name: CollectionName): Promise<unknown[]> {
    const ref = collection(this.db, 'users', this.uid, name);
    let snap;
    try {
      snap = await getDocsFromServer(ref);
    } catch {
      snap = await getDocsFromCache(ref);
    }
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  }

  async exportAll(fromServer = false): Promise<FullExport> {
    // Never hand out a backup that silently lacks a collection.
    if ([...this.listenerErrors.keys()].some((n) => !OPTIONAL_COLLECTIONS.has(n)))
      throw new Error('Some of your data could not be loaded. Reload the app and try again.');
    const out = {} as Record<CollectionName, unknown[]>;
    for (const name of COLLECTION_NAMES) {
      const rows = fromServer
        ? await this.readFromServer(name)
        : name === 'auditLog'
          ? await this.readAll(name)
          : [...this.data.get(name)!].map(([id, raw]) => ({ ...(raw as object), id }));
      out[name] = rows.map((r) => safeParseEntity(name, r)).flatMap((r) => (r.ok ? [r.value] : []));
    }
    return out as FullExport;
  }

  /** Permanently delete every document. Requires a connection so the deletion is confirmed. */
  async clearAll(): Promise<void> {
    if (!this.online) throw new Error('Connect to the internet to delete your cloud data.');
    // Read everything before deleting anything, so a failed read cannot leave a half-deleted ledger.
    const refs = [];
    for (const name of COLLECTION_NAMES) {
      try {
        const snap = await getDocsFromServer(collection(this.db, 'users', this.uid, name));
        refs.push(...snap.docs.map((d) => d.ref));
      } catch (e) {
        if (!(OPTIONAL_COLLECTIONS.has(name) && (e as { code?: string }).code === 'permission-denied')) throw e;
      }
    }
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const batch = writeBatch(this.db);
      for (const r of refs.slice(i, i + BATCH_LIMIT)) batch.delete(r);
      await batch.commit();
    }
  }

  dismissConflict(id: string) {
    this.conflicts = this.conflicts.filter((c) => c.id !== id);
    this.emitSync();
  }

  async dispose(): Promise<void> {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.listeners.clear();
    this.syncListeners.clear();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onNetwork);
      window.removeEventListener('offline', this.onNetwork);
    }
  }
}
