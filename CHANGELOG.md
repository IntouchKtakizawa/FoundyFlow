# Changelog

All notable changes to FoundyFlow (formerly FoundyLedger) are recorded here. The format follows Keep a Changelog and the project uses Semantic Versioning.

## 0.3.0 — product overhaul

### Upgrade note
- Cloud mode: deploy the updated `firestore.rules` **before or together with** the new app. Without them, savings goals and templates cannot be saved to Firestore. The rest of the ledger keeps working.

### Added
- Savings goals (on the Budgets page): target, saved amount, target date, required monthly amount, add and withdraw, archive. Goals are a tracker only; they never create transactions or change balances.
- Transaction templates: save one from the editor and apply it in one tap.
- Month-by-month income and spending comparison (6 or 12 months) on Overview and Analytics, with drill-down from months and categories into Transactions.
- Advanced transaction filters (type, categories, accounts, currency, tags, amount and date range) with removable chips, and keyboard shortcuts for edit, duplicate and save.
- CSV import marks rows that match a hand-entered transaction as possible duplicates, with a per-row choice that is off by default.
- One-tap Confirm (with Undo) for upcoming recurring items, and a 30-day timeline.
- Category colour and icon editor, and a currency preview in Settings.

### Changed
- New design system for light and dark themes, a grouped sidebar, a tablet icon rail and a phone tab bar with a central Add button.
- Redesigned Overview (balance first, then the calendar with spending heat levels), Transactions, Budgets, Accounts, Analytics, Reports, Audit and Settings.
- Database schema 3 adds the `goals` and `templates` collections. The upgrade is additive; existing records and older backups load unchanged.

### Fixed
- Restoring a backup no longer deletes everything before writing it back.
- Backup export now fails with an error instead of silently leaving out a collection that did not load.
- Signing out waits for queued offline writes and asks before discarding them.
- Re-importing a CSV exported by FoundyFlow no longer duplicates hand entries, and a mismatched currency column is rejected rather than ignored.
- Delete all data no longer re-creates the default records.
- Horizontal overflow on phones (Analytics and Settings).
- A category no longer survives switching a transaction from expense to income, and "Save and add another" no longer carries the recurring link to the next entry.

## 0.2.0 — calendar overview and FoundyFlow identity

### Added
- Overview calendar: a month calendar above the Overview figures. Each day shows income, expenses and a marker for recorded transactions, with today and the selected day highlighted. It has previous/next month and Today controls, and arrow-key and Page Up/Down navigation.
- Daily breakdown: selecting a day opens its total income, expenses, net cash flow and every transaction recorded on it, with category, description, edit and delete. It opens as a dialog on larger screens and a bottom sheet on phones, and has an empty state for days with no transactions.
- **+ Add Transaction** in the daily breakdown opens the existing transaction form with the selected date filled in (the current time for today, otherwise midday in your time zone). The calendar, breakdown and Overview figures update as soon as you save.
- Brand assets in `public/brand/`: the primary logo with wordmark for light and dark backgrounds, the app icon, a dark icon variant, the standalone glyph, an SVG favicon and a 32 px PNG favicon.

### Changed
- Renamed the app from FoundyLedger to FoundyFlow, with a new logo: a rounded "F" whose forward-leaning top arm and arrow-shaped middle arm suggest money moving forward. Navigation, sign-in, onboarding, settings, reports, the browser tab, PWA manifest and app metadata use the new name and mark. PWA icons are regenerated from the new mark.
- Dialogs fade in, and bottom sheets slide up. Both respect reduced-motion settings.
- Deleting transactions (with undo) is shared between the Transactions page and the daily breakdown.

### Compatibility
- Stored data is unchanged. Local database names, backup format id (`foundyledger-backup`), settings keys and Firestore rules keep their existing identifiers, so existing records, backups and installs carry over. No schema change.

## 0.1.0 — first release

### Added
- Accounts: bank, cash, savings, wallet and other accounts with Thai bank presets (SCB, KBank, Krungthai, Bangkok Bank). Balances are always derived from the ledger. Accounts with history cannot be deleted, only archived.
- Transactions: income, expenses, transfers, refunds and labelled balance adjustments, stored as integer minor units. Quick add (N), search (/), filters, sorting, pagination, bulk categorisation, duplicate warnings, confirmed delete with undo and a detail panel with change history.
- Categories and rule-based merchant categorisation (not AI), with create, rename, archive and priorities.
- Audit Centre: reconciliation with a full breakdown, discrepancy tracking, ten consistency checks with severity, explanations and review states, and a change history with before/after values.
- Analytics: spending by category and merchant, income by source, daily/weekly/monthly series, net cash flow, balance trends, average daily spending, largest expenses, recurring vs one-off and previous-period comparisons.
- Budgets: overall, category and custom-period budgets with warning thresholds and history.
- Recurring items: weekly, monthly, quarterly, annual and custom schedules with in-app reminders. Occurrences are only recorded after you confirm them.
- Reports: monthly summary, account statement, income and expense, category spending, cash flow, budget performance, reconciliation and audit reports, with CSV export and a print/PDF layout.
- Data: versioned schema with migrations, validated writes, JSON backup and restore, AES-GCM encrypted backups (PBKDF2), CSV import with preview and duplicate prevention, CSV export.
- Google sign-in with Firestore sync across devices, offline support, sync status, safe conflict handling and per-user security rules.
- Demo mode with synthetic data, onboarding, light and dark themes, installable PWA with update prompts.
