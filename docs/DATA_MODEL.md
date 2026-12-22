# Data model

The schemas in `src/types/schemas.ts` (Zod) are the single source of truth. `SCHEMA_VERSION` is 3. The local Dexie database uses the same collections, and so does Firestore under `users/{uid}/{collection}/{id}`.

## Common fields

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string ≤ 128 | Client-generated (`prefix-uuid`), or fixed for built-ins (`cat-food`) |
| `createdAt`, `updatedAt` | ISO instant (UTC) | |
| `rev` | integer ≥ 1 | Must equal stored rev + 1 on update (optimistic concurrency) |

## Money and dates

- **Money:**
  - Every amount is an integer of **minor units** (satang for THB, cents for USD, yen for JPY).
  - The allowed range is ±10¹⁴.
  - The number of decimal places comes from `Intl` (`currencyExponent`).
- **Instants:** stored in UTC ISO 8601 (`occurredAt`, `openingDate`, `asOf`).
- **Calendar dates:** stored as `YYYY-MM-DD` (budget periods, recurring dates). They are interpreted in the user's time zone.

## Collections

### accounts

- **Fields:** `name`, `type` (bank | cash | savings | wallet | other), `currency` (ISO 4217, **immutable after creation**), `openingBalanceMinor`, `openingDate`, `icon`, `color`, `institution?`, `notes?`, `archived`.
- **No stored balance:** see FINANCIAL_CALCULATIONS.md.
- **Deletion:** an account that has transactions cannot be deleted. It can only be archived.

### transactions

| Field | Notes |
| --- | --- |
| `type` | income, expense, transfer, refund, adjustment |
| `amountMinor` | Positive, except adjustments, which are signed and non-zero |
| `accountId` | Source account for transfers |
| `toAccountId`, `toAmountMinor?` | Transfers only. `toAmountMinor` is required when the currencies differ, because there is no automatic conversion |
| `categoryId?`, `merchant?`, `description?`, `notes?`, `tags[]` | |
| `occurredAt` | |
| `refundOf?` | Refunds only: the original expense |
| `recurringId?`, `recurringDate?` | Set when confirmed from a recurring schedule |
| `importFingerprint?` | Set for CSV imports |

### categories

- **Fields:** `name`, `kind` (expense | income), `icon`, `color`, `archived`, `builtin`.
- **Archiving:** archived categories stay on past transactions but are hidden from pickers.

### rules

- **Fields:** `pattern`, `match` (contains | startsWith | exact), `categoryId`, `priority` (0–1000; built-ins 100, user rules 200), `active`, `builtin`.

### budgets

- **Fields:** `name`, `categoryId?` (absent means the overall budget), `currency`, `amountMinor`, `period` (monthly | custom), `startDate?`, `endDate?`, `warnAtPercent`, `archived`.

### recurring

- **Fields:** `name`, `kind` (expense | income), `amountMinor`, `accountId`, `categoryId?`, `merchant?`, `frequency` (weekly | monthly | quarterly | annually | custom), `intervalDays?` (custom), `startDate`, `endDate?`, `skippedDates[]`, `active`, `notes?`.

### goals

- **Fields:** `name`, `currency`, `targetMinor`, `savedMinor` (0 or more), `targetDate?`, `notes?`, `archived`.
- A goal is a tracker only. It creates no transactions and changes no account balance.

### templates

- **Fields:** `name`, `type` (expense | income | transfer), `amountMinor?`, `accountId`, `toAccountId?`, `categoryId?`, `merchant?`, `notes?`.

### reconciliations

- **Fields:** `accountId`, `currency`, `asOf`, `actualMinor`, `breakdown`, `differenceMinor` (actual − expected), `status` (matched | discrepancy | resolved), `note?`, `resolvedAt?`.
- **Breakdown fields:** opening balance, income, expenses, transfers in and out, refunds, adjustments, expected balance and transaction count.

### findingStates

- **Fields:** `findingType`, `status` (open | reviewed | resolved | dismissed), `detectedAt`, `note?`.
- **ID:** the finding's deterministic ID.

### auditLog (append-only)

- **Fields:**
  - `at`, `kind`, `entityId?`, `summary`
  - `before?` and `after?`: JSON snapshots of at most 20 kB each
- **Kinds:**
  - `transaction.create`, `transaction.update`, `transaction.delete`
  - `account.create`, `account.update`, `account.delete`
  - `reconciliation.create`, `reconciliation.update`
  - `finding.update`
  - `data.import`, `data.restore`, `data.reset`
- **Rules:** Firestore rules allow creating entries but not updating them.
- **Limits:** this is **not tamper-proof**, because the account owner can still delete their data.

### settings (single document `prefs`)

- **Fields:** `currency` (display currency, default THB), `locale`, `timeZone` (default Asia/Bangkok), `dateFormat`, `theme`, `defaultAccountId?`, `onboardingComplete`.
- **Display currency:** changing it never rewrites stored amounts.

## Migrations

Dexie versions live in `src/db/dexie.ts`:

- **v1:** the original tables.
- **v2:** adds `findingStates` and `auditLog`, and backfills `rev` and `tags` on older rows.
- **v3:** adds `goals` and `templates`. Existing tables are not changed.

Backups made before a collection existed restore with that collection empty.

Backups record their format version. `parseBackup` validates every record, checks references (accounts, categories, refund links) and rejects duplicate IDs before a restore begins.

## Backup format

The plain backup format:

```json
{ "format": "foundyledger-backup", "schemaVersion": 3, "appVersion": "0.3.0", "exportedAt": "…", "data": { "accounts": [], "transactions": [] } }
```

The encrypted envelope, `foundyledger-backup-encrypted`:

- Contains PBKDF2-SHA-256 parameters (600,000 iterations and a random 16-byte salt), a 12-byte IV, and AES-256-GCM ciphertext of the plain backup.
