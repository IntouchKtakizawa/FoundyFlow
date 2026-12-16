# Security and privacy

## What FoundyLedger stores, and where

| Mode | Location | Encryption |
| --- | --- | --- |
| Local | IndexedDB `foundyledger-local` in this browser profile | Not encrypted by the app; protected by the operating system and browser profile only |
| Demo | IndexedDB `foundyledger-demo` (synthetic data) | Not applicable |
| Signed in | Firestore `users/{uid}/…`, plus a Firestore offline cache in IndexedDB | Encrypted in transit (TLS) and at rest by Google. **Not end-to-end encrypted.** Google, and anyone with admin access to the Firebase project, can technically read it. |

- **No bank access:** the app never asks for or stores bank logins, PINs or one-time codes. The account form warns against entering account numbers.
- **Website analytics:** FoundyFlow loads the Open Domains page analytics script. The app does not send ledger records to that service.
- **Logging:** ESLint forbids `console.log` in application code, and financial records are never logged.

## Firestore security rules (`firestore.rules`)

- **Access:**
  - Default deny.
  - Access only under `users/{uid}/…`, and only when `request.auth.uid == uid`.
  - The `users/{uid}` root document itself is not readable or writable.
- **Validation on every create and update:**
  - The exact allowed key set (`hasOnly`) and the types of each field.
  - Money is an integer of at most ±10¹⁴.
  - Enums, ISO date formats, and string and array size limits.
- **Concurrency:** `rev` must be ≥ 1 on create and exactly `rev + 1` on update, so stale writes from another device are rejected.
- **Field rules:** account currency is immutable. `auditLog` entries can be created but not updated. `settings` must be the single `prefs` document.
- **Tests:** `tests/rules/firestore.rules.test.ts` covers unauthenticated denial, cross-account read and write denial, validation failures, rev enforcement and the append-only log. They run on the emulator: `npm run test:rules`, which needs Java 21 and runs in CI.

## Authentication and sessions

- **Sign-in:** Google Sign-In through Firebase Authentication (popup). The session persists in IndexedDB, falling back to local storage.
- **Sign-out:**
  1. Sign out.
  2. Terminate Firestore.
  3. **Clear the Firestore offline cache.**
  4. Reload.

  The next person on the device starts with nothing cached. The same happens when switching accounts.
- **Unsent changes:** if changes have not uploaded yet, the app warns before signing out.

## App Check

Optional. If `VITE_FIREBASE_APPCHECK_SITE_KEY` is set, App Check starts with reCAPTCHA Enterprise. It is off by default; see FIREBASE_SETUP.md for the trade-offs.

## Browser hardening

- **CSP:** production builds include a Content-Security-Policy:
  - Scripts from self, the Google sign-in domains and `analytics.open-domains.com`.
  - The analytics host is also allowed in `connect-src` for page analytics requests.
  - No inline scripts (the theme bootstrap is a separate file).
  - `object-src 'none'`, `base-uri 'self'` and `form-action 'self'`.
- **PWA caching:**
  - The service worker precaches static build files only and has no runtime caching rules.
  - Firestore traffic and any financial data never enter the service-worker cache, so nothing is served from a shared or public cache.
- **CSV exports:** text cells that start with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with `'`, to prevent formula injection in spreadsheet apps.
- **Imports:** file reads are size-capped (backups 25 MB, CSV 10 MB). Every imported record is validated by the same schemas as normal writes.

## Backups

- **Plain JSON backups** are readable by anyone with the file. The UI says so.
- **Encrypted backups:**
  - AES-256-GCM with a key derived by PBKDF2-SHA-256, 600,000 iterations, a random salt and a random IV, all through WebCrypto.
  - The passphrase must be at least 10 characters.
  - A lost passphrase cannot be recovered.
- **Git:** `.gitignore` excludes backup and export filename patterns and `.env*` files. Tests use synthetic data only.

## Data rights

- **Export everything:** Settings → Data (JSON backup, CSV).
- **Delete permanently:** Settings → Data → Delete all data.
  - In cloud mode this deletes every document under your user path, then signs out and clears the device.
  - It needs a connection and a typed confirmation.

## Secrets

- **Firebase web config:** `VITE_FIREBASE_*` values are public client identifiers, not secrets. Access is enforced by security rules. They are still kept out of git (`.env.local` locally, repository variables in CI).
- **Admin credentials:** no Admin SDK credentials or service-account keys are used or needed. Never add them to this repository.

## Reporting a vulnerability

Please report security issues privately to the maintainer rather than in a public issue.
