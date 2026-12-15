# Roadmap

Nothing in this list is built yet. Each item names the extension point it would use, so that adding it does not need a redesign.

## v0.2.0 priorities

1. **Verify sync against a real Firebase project.** Run the phone→computer acceptance test on real devices, and watch Firestore read usage on the Spark plan.
2. **Bank statement CSV presets:** column mappings for SCB, KBank, Krungthai and Bangkok Bank exports.
   - Extension point: `previewImport` already supports header aliases and DD/MM/YYYY dates.
3. **Credit card accounts:** a liability account type, so negative balances are expected and statements reconcile.
   - Extension points: `ACCOUNT_TYPES`, the negative-balance check and the Firestore rules enum.
4. **Split transactions:** one payment across several categories.
   - Extension point: a `splits[]` field on transactions. Analytics would read splits wherever it reads `categoryId`.
5. **Attachments for receipts**, stored on-device first. Cloud Storage would need a deliberate quota and cost review.
6. **Thai language UI:** extract strings to message catalogs. The formatting is already Intl-based.

## Later

- **Multi-currency totals:** totals converted with user-entered exchange rates, stored as explicit rate records and never fetched silently.
- **Goals and savings targets:** built on the existing budget-period engine.
- **Shared ledgers** for households:
  - Firestore paths would become `ledgers/{ledgerId}` with member lists in the security rules.
  - All Firestore paths are built inside `CloudStore`, so only that adapter and the rules would change.
- **End-to-end encryption for the cloud copy:**
  - A `DataStore` decorator would encrypt documents with a key derived from a passphrase, reusing `src/lib/crypto.ts`.
  - The trade-off: server-side rules could no longer validate fields.
- **Tamper-evident history:** a hash-chained `auditLog`, where each entry includes the previous entry's hash. A verifier would report any break.
- **Scheduled reports:** email or download reminders. This would need a server and is out of scope for a static app.
- **Native apps:** wrap the PWA, or reuse `src/domain` and `src/services` in React Native.

## Not planned

- **Bank connections or screen scraping:** FoundyLedger will not ask for banking credentials.
- **Investment, trading or tax advice.**
