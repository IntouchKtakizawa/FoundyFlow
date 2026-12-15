# Architecture

FoundyLedger is a static single-page app: React 19, strict TypeScript and Vite. It has no server of its own. Data lives in one of two stores behind a single interface.

```
UI (src/features, src/components)
  │  hooks: useLedger · useService · useSync · useSettings · useDerived
  ▼
LedgerService (src/services/ledgerService.ts)   ← every write: validate (Zod) → rev → audit log
  │  commit(WriteOp[])
  ▼
DataStore interface (src/db/types.ts)
  ├─ LocalStore  (src/db/dexie.ts)     IndexedDB via Dexie: local mode and demo mode
  └─ CloudStore  (src/db/firestore.ts) Firestore with persistent offline cache: signed-in mode
Pure domain engines (src/domain): ledger · analytics · budgets · recurring · reconciliation · duplicates · categorize · audit
```

## One source of truth per session

`src/app/Session.tsx` chooses exactly one store when the app starts:

| Situation | Store | Database |
| --- | --- | --- |
| Demo requested (`localStorage foundyledger.mode=demo`) | `LocalStore('demo')` | IndexedDB `foundyledger-demo` |
| Build has no Firebase config, or is the e2e build | `LocalStore('local')` | IndexedDB `foundyledger-local` |
| Firebase configured, signed in | `CloudStore(db, uid)` | Firestore `users/{uid}/…` with persistent local cache |
| Firebase configured, signed out | none | Sign-in screen |

- **No background merging:**
  - When signed in, Firestore and its offline cache are the only copy. There is no IndexedDB mirror to merge.
  - Local data moves to the cloud only when the user explicitly restores a backup, never automatically.
- **Demo isolation:** demo data is never mixed with real data, and leaving demo mode deletes the demo database.

## Reads

- Each store exposes an immutable `LedgerSnapshot` and a subscription. Components read it with `useSyncExternalStore`.
- **LocalStore** uses a Dexie `liveQuery` across all tables.
- **CloudStore** opens one `onSnapshot` listener per collection, with `includeMetadataChanges`.
  - The audit log listener is limited to the newest 300 entries. A full export reads the rest.
  - The snapshot becomes `ready` once settings are present from the server or the cache.

## Writes

- `LedgerService` builds `WriteOp[]`:
  - Every value passes `parseEntity` (Zod) and carries `rev` = stored rev + 1, with `expectedRev` set.
  - User-visible changes add an `auditLog` op to the same commit.
- **LocalStore** commits inside one Dexie transaction and throws `ConcurrentEditError` if a rev is stale.
- **CloudStore**:
  - Checks `expectedRev` against its snapshot.
  - Writes with `writeBatch` in chunks of at most 450 operations.
  - **Does not await server acknowledgement**, so the UI never blocks when offline.
  - If the server later rejects a write (rules, or a stale rev from another device), the rejection becomes a `SyncConflict` shown in Settings → Privacy & sync. It is never retried automatically.
- **Idempotency:** IDs are client-generated UUIDs written with `set`, so a retried write cannot duplicate a record. CSV imports use a fingerprint-derived ID for the same reason.

## Sync status

`useSync()` returns `local`, `synced`, `syncing`, `offline` or `error`. These are derived from:

- snapshot metadata (`hasPendingWrites`, `fromCache`)
- `navigator.onLine`
- the number of commits still waiting

## Sign-out and account switching

1. `signOut`
2. Terminate Firestore.
3. `clearIndexedDbPersistence`
4. Reload the page.

This removes the previous user's cached ledger from the browser.

## Derived data

- **Recomputed on every change:** balances, analytics, budgets, recurring occurrences and audit findings. These are pure functions of the snapshot.
- **Persisted for findings:** only the review state (status, note, first-detected date), in `findingStates`. A finding's ID is deterministic: its type plus a hash of the related record IDs.

## Routing, PWA and hosting

- **Routing:** `HashRouter`, so GitHub Pages needs no server rewrites. Pages are code-split with `React.lazy`.
- **Firebase loading:** the SDK is loaded lazily, only when cloud mode is used.
- **Service worker:** `vite-plugin-pwa` with `registerType: 'prompt'`.
  - It precaches static build assets only. Runtime caching is disabled, so API responses and financial data never enter the service-worker cache.
- **CSP:** a Content-Security-Policy meta tag is injected in production builds.

## Extensibility (see ROADMAP.md)

- New storage backends implement `DataStore`.
- New audit checks add a `FindingType` and a section in `runAudit`.
- New report types add a case in `src/features/reports/reportBuilders.ts`, which is a pure, format-neutral report model.
