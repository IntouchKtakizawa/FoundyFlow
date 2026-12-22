# FoundyFlow

<img src="public/brand/foundyflow-logo-light.svg" alt="FoundyFlow" height="40" />

**Know where your money goes.** A personal finance and auditing app by DevFoundy (formerly FoundyLedger).

FoundyFlow is a record-keeping tool. You record income, spending, transfers and refunds across your bank accounts, cash and e-wallets. It works out every balance from your records, checks them against your real balances, and points out entries that look inconsistent. It never connects to a bank, never asks for banking credentials, and never invents transactions.

Version 0.3.0 · MIT licence · Defaults: English, Thai baht (THB), Asia/Bangkok.

## Features

- **Accounts:** bank, cash, savings, wallet and other account types, with Thai bank presets (SCB, KBank, Krungthai, Bangkok Bank). Balances are always calculated from the ledger.
- **Transactions:**
  - Five types: income, expense, transfer, refund, and labelled balance adjustment.
  - Quick add (`N`), search (`/`), advanced filters, sorting and bulk categorisation.
  - One-tap duplicate and reusable templates.
  - Duplicate warnings, confirmed delete with undo, and a per-transaction change history.
- **Categorisation:** rule-based merchant matching (e.g. Sukiya → Food, BTS → Transport). It is not AI.
- **Audit Centre:**
  - Reconciliation with a full breakdown and discrepancy tracking.
  - Ten consistency checks, each with a severity, an explanation and a review workflow.
  - A before/after change history.
- **Overview:** total balance, this period's income and spending, and a spending calendar with daily breakdowns.
- **Analytics, budgets, goals, recurring items and reports:**
  - Month-by-month comparisons and charts that open the matching transactions.
  - Optional budgets and savings goals. Goals never create transactions.
  - 8 report types, with CSV export and print/PDF output.
- **Data:**
  - Versioned schema with migrations.
  - JSON backup and restore, plus AES-GCM encrypted backups.
  - CSV import with preview, duplicate detection and a per-row choice for possible duplicates.
- **Sync (optional):**
  - Google sign-in with Firestore sync across devices.
  - Works offline, shows sync status, and handles conflicts safely.
- **PWA:**
  - Installable, works offline, and prompts when an update is available.
  - Financial data is never put in a public cache.
- **Demo mode:** runs on synthetic data that is kept apart from real records.

## Quick start

```bash
npm ci
npm run dev
```

Open the printed URL (`/FoundyFlow/`). Without Firebase configuration the app runs in **local mode**: all data stays in this browser's IndexedDB.

To enable Google sign-in and cross-device sync, follow [docs/FIREBASE_SETUP.md](docs/FIREBASE_SETUP.md).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (does not open a browser) |
| `npm run build` | Type-check and production build |
| `npm run preview` | Serve the production build on port 4317 |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm test` | Unit and integration tests (Vitest, fake IndexedDB) |
| `npm run test:e2e` | End-to-end tests (Playwright, headless, desktop + Pixel 7) |
| `npm run test:rules` | Firestore security rules and two-device sync tests on the Firebase emulators (needs Java 21) |
| `npm run icons` | Regenerate PWA icons from `public/mark.svg` |
| `npm run check` | Lint, typecheck, unit tests and build |

On macOS, install Java with `brew install openjdk@21`. Homebrew keeps it off the default `PATH`, so run the rules tests with:

```bash
PATH="/opt/homebrew/opt/openjdk@21/bin:$PATH" npm run test:rules
```

## Deployment

The app is a static site for GitHub Pages:

- `.github/workflows/ci.yml` runs lint, types, unit, e2e and emulator rules tests.
- `.github/workflows/deploy-pages.yml` publishes only when started by hand, or when the repository variable `PAGES_PUBLISH` is `true`.
- Set Pages → Source to **GitHub Actions**.
- The Vite base path is `/FoundyFlow/` and can be overridden with `BASE_PATH`.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Financial calculations](docs/FINANCIAL_CALCULATIONS.md)
- [Audit engine](docs/AUDIT_ENGINE.md)
- [Security and privacy](docs/SECURITY.md)
- [User guide](docs/USER_GUIDE.md)
- [Firebase setup](docs/FIREBASE_SETUP.md)
- [Roadmap](docs/ROADMAP.md)
- [Changelog](CHANGELOG.md)
- [Notes for AI coding agents](AGENTS.md)

## Privacy in one paragraph

- **Storage:**
  - Local mode keeps everything in your browser.
  - Signed-in mode stores your ledger in Firestore under your Google account. Security rules isolate it per user.
  - Your data is **not end-to-end encrypted**: Google and the Firebase project owner can technically access it.
- **Website analytics:** FoundyFlow uses Open Domains for page analytics.
- **Leaving:** you can export everything and permanently delete everything.

See [SECURITY.md](docs/SECURITY.md).
