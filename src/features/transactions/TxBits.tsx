/** Shared transaction presentation helpers. */
import type { ReactNode } from 'react';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { Account, Category, Transaction } from '../../types/schemas';
import { useFormat } from '../../hooks/useFormat';
import { cx } from '../../components/ui';

export function txTitle(tx: Transaction, accounts: Map<string, Account>): string {
  if (tx.type === 'transfer') return `${accounts.get(tx.accountId)?.name ?? 'Unknown'} → ${tx.toAccountId ? (accounts.get(tx.toAccountId)?.name ?? 'Unknown') : '?'}`;
  if (tx.type === 'adjustment') return tx.description ?? 'Balance adjustment';
  return tx.merchant ?? tx.description ?? (tx.type === 'income' ? 'Income' : tx.type === 'refund' ? 'Refund' : 'Expense');
}

export function TypeIcon({ type }: { type: Transaction['type'] }) {
  const map = {
    income: { I: ArrowDownLeft, c: 'bg-ok-wash text-ok' },
    expense: { I: ArrowUpRight, c: 'bg-surface-2 text-ink' },
    transfer: { I: ArrowLeftRight, c: 'bg-wash text-blue' },
    refund: { I: RotateCcw, c: 'bg-ok-wash text-ok' },
    adjustment: { I: SlidersHorizontal, c: 'bg-warn-wash text-warn' },
  } as const;
  const { I, c } = map[type];
  return (
    <span className={cx('flex size-8 shrink-0 items-center justify-center rounded-full', c)} aria-hidden>
      <I className="size-4" />
    </span>
  );
}

/** Signed amount from the perspective of the given account (or the source account). */
export function TxAmount({ tx, account, perspective }: { tx: Transaction; account?: Account; perspective?: string }) {
  const fmt = useFormat();
  const cur = account?.currency ?? fmt.currency;
  let value = tx.amountMinor;
  let sign: 1 | -1 | 0 = 0;
  if (tx.type === 'income' || tx.type === 'refund') sign = 1;
  else if (tx.type === 'expense') sign = -1;
  else if (tx.type === 'adjustment') sign = tx.amountMinor >= 0 ? 1 : -1;
  else if (tx.type === 'transfer' && perspective) {
    if (tx.toAccountId === perspective) {
      sign = 1;
      value = tx.toAmountMinor ?? tx.amountMinor;
    } else sign = -1;
  }
  const abs = Math.abs(value);
  return (
    <span className={cx('tnum whitespace-nowrap font-medium', sign > 0 && 'text-ok', tx.type === 'transfer' && !perspective && 'text-muted')}>
      {sign > 0 ? '+' : sign < 0 ? '−' : ''}
      {fmt.money(abs, cur)}
    </span>
  );
}

export function TxListItem({
  tx,
  accounts,
  categories,
  onClick,
  perspective,
  hideDate,
  leading,
  trailing,
}: {
  tx: Transaction;
  accounts: Map<string, Account>;
  categories: Map<string, Category>;
  onClick?: () => void;
  perspective?: string;
  /** Show the time instead of the date, for lists already grouped by day. */
  hideDate?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const fmt = useFormat();
  const account = accounts.get(perspective && tx.toAccountId === perspective ? perspective : tx.accountId);
  const cat = tx.categoryId ? categories.get(tx.categoryId) : undefined;
  const meta = [
    hideDate ? fmt.time(tx.occurredAt) : fmt.date(tx.occurredAt),
    tx.type === 'transfer' ? 'Transfer' : tx.type === 'adjustment' ? 'Adjustment' : (cat?.name ?? (tx.type === 'refund' ? 'Refund' : 'Uncategorised')),
    tx.type !== 'transfer' ? accounts.get(tx.accountId)?.name : undefined,
  ].filter(Boolean);
  return (
    <li className="flex items-center gap-1">
      {leading}
      <button type="button" onClick={onClick} className="flex min-w-0 flex-1 items-center gap-3 rounded-[10px] px-2 py-2.5 text-left hover:bg-surface-2">
        <TypeIcon type={tx.type} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{txTitle(tx, accounts)}</span>
          <span className="block truncate text-xs text-muted">{meta.join(' · ')}</span>
        </span>
        <span className="shrink-0 text-sm">
          <TxAmount tx={tx} account={account} perspective={perspective} />
        </span>
      </button>
      {trailing}
    </li>
  );
}
