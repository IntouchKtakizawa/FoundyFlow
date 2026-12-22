# User guide

## Getting started

1. **Choose how to start:**
   - **Get started** walks you through your preferences: currency (THB by default), number and date format, and theme.
   - **Explore with demo data** loads synthetic sample data, kept apart from your real records. Use **Exit demo** to delete it.
2. **Add your first account:**
   - Thai bank presets (SCB, KBank, Krungthai, Bangkok Bank) fill in the type, colour and provider.
   - Enter today's balance as the **opening balance**, or the balance on the day you start tracking.
3. **You can skip any step** and set things up later from Accounts and Settings.

If this copy of FoundyFlow has sync enabled, sign in with Google first. Your data then follows you to every device where you sign in.

## Recording money

Press **Add** (or `N`) and choose a type:

| Type | Use for | Counts as |
| --- | --- | --- |
| Income | Salary, allowance, freelance payments | Income |
| Expense | Purchases, bills, fares | Spending |
| Transfer | Moving money between your own accounts: ATM withdrawals, e-wallet top-ups, savings | Neither. Both balances change. |
| Refund | Money returned for a purchase. Link it to the original expense. | Reduces spending in that category |
| Adjustment | A labelled correction to a balance | Excluded from analytics |

Tips:

- **Categories:** type the merchant and FoundyFlow suggests a category from your rules (Sukiya → Food, BTS → Transport). You can always change it.
- **Duplicates:** if an identical entry was recorded shortly before, you are asked to confirm.
- **Transfers between currencies:** you must enter the amount received. Nothing is converted automatically.

## The overview calendar

The calendar at the top of the Overview shows one month at a time.

- **Day cells:** each day shows its income (+) and expenses (−) in your display currency. A dot marks every day with recorded transactions. Today has an orange circle and the selected day is outlined.
- **Moving around:** use the arrows to change month and **Today** to come back. On a keyboard, the arrow keys move between days and Page Up / Page Down change month.
- **A day's breakdown:** select a day to see its total income, expenses, net cash flow and every transaction on it. You can edit or delete any of them there. On a phone it opens as a bottom sheet.
- **Adding to a day:** **+ Add Transaction** opens the usual form with that date already filled in. It uses the current time if the day is today, otherwise midday. The calendar, the breakdown and the Overview figures update as soon as you save.
- **What counts:** the figures follow the same rules as the rest of the app. Transfers and adjustments are listed but not counted, refunds reduce expenses, and days are calendar days in your time zone.

## Finding and fixing transactions

- **Search and filter:** the **Transactions** page has search (`/`), sorting and filters for type, category, account, currency, tag, amount and date range. Active filters show as chips that you can remove.
- **Templates:** save an entry as a template from the form, then apply it in one tap next time.
- **From a chart:** select a month or a category in Overview or Analytics to open the matching transactions.
- **Bulk actions:** select rows to categorise or delete them in bulk. Deleting asks for confirmation and offers **Undo**.
- **Details:** click a transaction to see its details and change history, edit it, duplicate it or record a refund.

## Accounts

- **Balances:** each balance is calculated from its opening balance plus everything recorded since.
- **Running balance:** open an account to see its running balance.
- **Removing an account:** archive accounts you no longer use. An account with history cannot be deleted, so no records are lost.

## Audit Centre

- **Reconcile:**
  1. Open your banking app or count your cash.
  2. Enter the actual balance.
  3. FoundyFlow shows the expected balance, step by step, and the difference.
  - A difference is recorded as a discrepancy. Look for missing or duplicate entries first. If you cannot explain it, you may record an explicit adjustment.
  - Nothing is changed automatically.
- **Findings:** automatic checks such as possible duplicates, missing categories, negative balances and missed bills.
  - For each one, read the explanation, then **Mark reviewed**, **Resolve** or **Dismiss**. You can add a note, and **Reopen** at any time.
  - Findings are prompts to check, not accusations.
- **Audit history:** every change to transactions, accounts and reconciliations, with before and after values. You can export it as CSV.
  - This history helps you trace changes, but it is not a tamper-proof record.

## Analytics, budgets, goals and recurring items

- **Analytics:** where money goes by category, merchant and time. Comparisons are with the previous period, and you can filter by account, category and currency.
- **Budgets:**
  - Set a monthly or custom-period amount for everything or for one category.
  - Choose when to be alerted (80% by default).
  - Previous months are shown for context.
- **Savings goals** (optional, on the Budgets page):
  - Set a target and, if you like, a date. The app shows how much to save each month.
  - Add or withdraw amounts as you save. Goals do not create transactions or change account balances.
- **Recurring:**
  - Add subscriptions, bills and regular income.
  - Due and overdue items appear at the top. **Confirm** records the scheduled amount with **Undo**; **Record** opens a prefilled entry to adjust first; **Skip** marks it as not happening.
  - Estimated monthly and annual commitments are shown.

## Reports

1. Choose one of the eight reports and a period (or a month).
2. Then:
   - **Export CSV** downloads the report as a spreadsheet file.
   - **Print / PDF** opens your browser's print dialog. Choose "Save as PDF".

Every report shows the period, the currency and when it was generated.

## Your data

Everything below is under **Settings → Data**:

- **Backups:**
  - Download a JSON backup. Prefer the **encrypted backup**: choose a passphrase of at least 10 characters, and remember it, because it cannot be recovered.
- **Restore:**
  - Choose a backup file. It is checked completely before anything happens.
  - Restoring replaces all current data and needs you to type RESTORE.
- **CSV import:**
  - Preview each row as ready, already imported, possible duplicate or error. Possible duplicates match an entry you typed yourself and are left out unless you tick them. Choose an account for rows without one, then import.
  - Importing the same file twice does not create duplicates.
- **Delete all data:** permanent, and needs you to type DELETE.

Settings → **Privacy & sync** explains where your data is stored. It also shows sync status and any edits that could not be saved because the same item changed on another device. For each one, you choose which version to keep.

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `N` | Add a transaction |
| `/` | Search transactions |
| `?` | Show shortcuts |
| `E` / `D` | Edit or duplicate the focused transaction |
| Up / Down | Move between transactions |
| `Ctrl`/`⌘` + `Enter` | Save in the form (add `Shift` to save and add another) |
| `G` then `O` / `T` / `A` / `Y` / `U` / `B` / `R` / `P` / `S` | Go to Overview, Transactions, Accounts, Analytics, Audit, Budgets, Recurring, Reports, Settings |

## Install and offline use

- **Install:** use your browser's **Install** or **Add to Home Screen**.
- **Offline:** after the first visit, FoundyFlow opens and works offline. In sync mode, changes upload when you reconnect.
- **Updates:** when a new version is ready, a banner offers **Update**.
