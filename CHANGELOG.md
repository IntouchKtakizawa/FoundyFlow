# Changelog

All notable changes to FoundyLedger are recorded here. The format follows Keep a Changelog and the project uses Semantic Versioning.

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
