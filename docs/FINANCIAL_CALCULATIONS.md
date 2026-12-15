# Financial calculations

All arithmetic uses integer minor units. Totals use `sumMinor`, which throws if a result would leave the safe-integer range. Currencies are **never converted**: every total is per currency, and totals in other currencies are shown separately and labelled "not converted".

## Balances (`src/domain/ledger.ts`)

`balance(account, at) = openingBalance + Σ effects of transactions dated on or after the opening date and up to the given time`

| Type | Effect |
| --- | --- |
| income, refund | + amount on the account |
| expense | − amount on the account |
| adjustment | + signed amount on the account |
| transfer | − amount on the source, + (`toAmountMinor` ?? amount) on the destination |

Transactions dated before an account's opening date are excluded, and the Audit Centre flags them.

## Income, spending and cash flow (`src/domain/analytics.ts`)

- **What counts:** only income, expense and refund transactions in the selected currency, accounts and date range. Transfers and adjustments are never income or spending.
- **Net spending** = expenses − refunds.
- **Net cash flow** = income − net spending.
- **Refunds and categories:** a refund counts against its original expense's category. A refund with no link uses its own category.
- **Average daily spending** = net spending ÷ the number of days in the range. For "all time", the range starts at the first transaction.
- **Previous-period comparison:**
  - Normally the previous period is the window of the same length immediately before.
  - "This month" is compared with the same number of days at the start of last month, so the comparison is like-for-like.
- **Recurring vs one-off:** an expense counts as recurring when it is linked to a schedule, or when it matches an active schedule's merchant or category in the same account.

## Date ranges (`src/lib/dates.ts`)

- **Range bounds:** ranges are half-open `[start, end)` in UTC instants, computed from day keys in the user's time zone. Asia/Bangkok has no daylight saving, but other zones are handled through `Intl`.
- **Weeks** start on Monday.
- **Month arithmetic** keeps an anchor day and clamps to the end of the month. A schedule starting on 31 January falls on 28 or 29 February, then 31 March.

## Budgets (`src/domain/budgets.ts`)

- **Spent** = net spending in the budget's currency and period. A category budget counts only that category, with refunds subtracted.
- **Remaining and used:** remaining = amount − spent; percent used = spent ÷ amount.
- **States:**
  - "On track" below the warning percentage
  - "Approaching limit" at or above it
  - "Over budget" when spent exceeds the amount
- **History:** shows the previous six calendar months for monthly budgets.

## Recurring (`src/domain/recurring.ts`)

- **Occurrences** are generated from the start date by frequency: 7 days, 1, 3 or 12 months, or a custom number of days. Skipped dates and dates after the end date are excluded.
- **Matching:** an occurrence is *paid* when a transaction is linked to it, or when one in the same account is within ±5 days, within 10% of the amount, and has the same merchant or category.
- **States:** due today, overdue (past and unpaid), or upcoming.
- **Estimates:**
  - Monthly equivalent: weekly × 52 ÷ 12, quarterly ÷ 3, annual ÷ 12, custom × 365.25 ÷ interval days ÷ 12.
  - Annual equivalent: weekly × 52, monthly × 12, quarterly × 4, annual × 1, custom × 365.25 ÷ interval days.
- **No automatic records:** nothing is ever recorded automatically. Confirming an occurrence opens the editor with a prefilled draft.

## Reconciliation (`src/domain/reconciliation.ts`)

```
expected = opening balance + income − expenses + transfers in − transfers out + refunds ± adjustments
difference = actual − expected
```

- **Outcome:** a difference of 0 is *matched*; anything else is a *discrepancy*.
- **Resolving:** a discrepancy can be resolved with a note. The user may also record an explicit, labelled adjustment, but the app never creates one on its own.

## Display currency

The display currency only chooses which totals to show by default. Stored amounts keep the currency of their account and are never reinterpreted.
