# Audit engine

`runAudit()` in `src/domain/audit.ts` is a pure function of the ledger snapshot. It runs on every change and returns **findings**: prompts for the user to check something. Findings never change data. They make no claim of fraud or wrongdoing; most have ordinary explanations.

## Finding structure

| Field | Meaning |
| --- | --- |
| `id` | Deterministic: the type plus a hash of the related record IDs. The same problem keeps the same ID across runs and devices. |
| `type`, `severity` | See the table below. Severity is Information, Warning or Critical. |
| `title`, `explanation`, `recommendedAction` | Plain-language text shown in the Audit Centre |
| `relatedTransactionIds`, `accountId?`, `reconciliationId?` | Links to the underlying records |
| `facts` | Values used for display (difference, lowest balance, median, date) |

- **Review state** is stored separately in `findingStates`: status (open → reviewed → resolved / dismissed, and reopen), an optional note, and the first-detected date.
- **Outstanding** means open or reviewed. Resolved and dismissed findings stay visible under their filters.
- **Disappearing findings:** if the underlying problem is fixed (for example, a duplicate is deleted), the finding no longer appears. Its stored state remains harmlessly.

## Checks

| # | Type | Severity | Rule |
| --- | --- | --- | --- |
| 1 | Possible duplicate | Warning | Same account, type, amount, normalised merchant or description, and destination, recorded **within 15 minutes** of each other (including identical import timestamps). Routine repeats such as a daily fare are deliberately not flagged. |
| 2 | Missing category | Information | Expenses with no category, or with a category that no longer exists. Refunds use their original expense's category. |
| 3 | Uncategorised income | Information | Income with no source category |
| 4 | Unusually large transaction | Information | See the next section |
| 5 | Inconsistent transfer | Critical or Warning | No destination; same source and destination; a deleted account; different currencies without a received amount; or a received amount that differs from the sent amount in the same currency |
| 6 | Inconsistent refund | Warning | The refund links to a missing or non-expense record, or the refunds on one expense add up to more than the expense |
| 7 | Unresolved discrepancy | Critical | The latest reconciliation of an account is a discrepancy that has not been resolved and has not been superseded by a later matching reconciliation |
| 8 | Date needs checking | Warning | The date cannot be read, is before 2000, is more than 24 hours in the future, or is before the account's opening date (and so is excluded from the balance) |
| 9 | Possibly missed recurring | Warning | An active schedule's occurrence passed more than 3 days ago (looking back up to 90 days), with no matching or linked transaction and not skipped |
| 10 | Unexpected negative balance | Critical for cash, Warning otherwise | The running balance of a bank, cash, savings or wallet account dropped below zero ("other" accounts, such as credit, are exempt) |

The Audit Centre sorts findings by severity, with critical first.

## Large transactions

Each expense is compared with the most specific history that has at least 10 expenses:

1. Its **category**, in the same currency.
2. Otherwise, its **account**.
3. Otherwise, all expenses in the **currency**.

An expense is flagged when it exceeds `max(4 × median, median + 8 × MAD)` of that history (MAD is the median absolute deviation).

- **Recurring expenses are skipped:** expenses linked to a schedule (`recurringId`), such as rent or subscriptions, are expected amounts and are never flagged.
- **Why this design:** comparing with one global median flags every non-food purchase in a food-heavy ledger. Comparing within the category catches what the check is for: a misplaced decimal point (฿6,500 lunch instead of ฿65.00).

## Reconciliation

The Audit Centre's Reconcile tab:

1. Shows the full breakdown (see FINANCIAL_CALCULATIONS.md) as of a chosen moment.
2. Compares it with the actual balance the user enters.
3. Saves the result as a `reconciliation` record:
   - A zero difference is *matched*.
   - Anything else is a *discrepancy*, which creates finding 7.

Resolving a discrepancy records a note and never creates transactions. The user may record an explicit, labelled adjustment from the result panel. That is a deliberate, visible transaction of type `adjustment`, excluded from analytics.

## Change history

`auditLog` records:

- creation, edit and deletion of transactions and accounts
- reconciliations
- finding reviews
- re-applied sync conflicts
- imports, restores and resets

Each entry stores **before and after values**. In the cloud, the log is append-only: rules deny updates to entries.

**Limitation:** this is not a tamper-proof or independently verified accounting record. Anyone with access to the account or the browser profile could delete data. The app says so wherever the history is shown.

## Adding a check

1. Add the type to `FINDING_TYPES` and `FINDING_LABELS`.
2. Add a section to `runAudit` that produces deterministic IDs (`fid(type, ...ids)`).
3. Write wording that explains, recommends an action, and does not accuse.
4. Extend `tests/unit/engines.test.ts`. The "detects each finding type" test enumerates every type.
