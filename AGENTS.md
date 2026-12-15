# Notes for AI coding agents

Read this before you change FoundyLedger.

## Ground rules

- **Money is integer minor units:**
  - Use `amountMinor` everywhere and never floats.
  - Parse input with `parseMoney`. Format with `formatMoney` / `useFormat().money`.
  - Add with `sumMinor`, which guards against unsafe integers.
- **Balances are derived, never stored.** See `src/domain/ledger.ts`. Do not add a balance field to accounts.
- **What counts as income and spending:**
  - Transfers are not income or spending. Adjustments are excluded from analytics.
  - Refunds reduce spending in the original expense's category.
  - Use `flowTransactions` / `summariseFlows`; do not re-implement them.
- **Never fabricate transactions.**
  - Reconciliation records discrepancies.
  - Recurring schedules only *suggest* occurrences.
  - An adjustment is created only when the user explicitly records one.
- **Every write goes through `LedgerService` → `DataStore.commit(WriteOp[])`:**
  - Writes are validated with Zod (`parseEntity`).
  - They carry `rev` (stored rev + 1). Stale writes are rejected locally and by Firestore rules.
  - User-visible changes to transactions, accounts and reconciliations also append an `auditLog` entry in the same commit.
- **The UI never imports Firebase or Dexie directly.** Use `useLedger`, `useService`, `useSync` and the other hooks in `src/app/StoreContext.tsx`.
- **Dates are time-zone aware:**
  - Use the helpers in `src/lib/dates.ts`: day keys, half-open ranges, `zonedToUtc`.
  - Never use `new Date().getDate()` for user-facing days.
- **Audit wording must not imply fraud or wrongdoing.**
  - Findings are prompts to check.
  - Do not call rule-based categorisation "AI".
- **Logging:** no `console.log` in `src/`. ESLint enforces this. Never log financial records.

## Schema changes

1. Update the Zod schema in `src/types/schemas.ts` and bump `SCHEMA_VERSION`.
2. Add a Dexie version with an `upgrade()` in `src/db/dexie.ts`. Keep the old version's store definition.
3. Mirror the change in `firestore.rules` (the `hasOnly` key lists and validators). Add a rules test.
4. Make `parseBackup` accept older backups.

## Testing

- **Unit tests:** `npm test`. Domain engines are pure and tested with synthetic fixtures (`tests/unit/fixtures.ts`).
- **End-to-end tests:** `npm run test:e2e`.
  - Playwright runs **headless only**.
  - It builds with `--mode e2e`, which forces local mode, so no real backend is touched.
- **Rules and sync tests:** `npm run test:rules`. They need Java 21 for the Firebase emulators and use the `demo-foundyledger` project id.
- **Test data:** use synthetic data only. Never commit backups, exports or `.env` files.

## Where things live

| Area | Path |
| --- | --- |
| Domain logic (pure) | `src/domain/` |
| Storage adapters | `src/db/` (`dexie.ts` local/demo, `firestore.ts` cloud) |
| Write API | `src/services/ledgerService.ts` |
| Session / store selection | `src/app/Session.tsx` |
| Feature pages | `src/features/<area>/` |
| Shared UI | `src/components/` |
