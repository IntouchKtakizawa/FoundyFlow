/**
 * Daily financial breakdown for a calendar day: totals, every transaction
 * recorded that day with edit and delete, and a quick add pre-dated to the day.
 * A centred dialog on larger screens, a bottom sheet on phones.
 */
import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useEditor } from '../../app/AppContexts';
import { useDerived, useLedger, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Modal } from '../../components/Modal';
import { Button, IconButton, cx } from '../../components/ui';
import { daySummary, defaultInstantOnDay, longDayLabel, transactionsOnDay } from '../../domain/calendar';
import { addDays, dayKey } from '../../lib/dates';
import type { Transaction } from '../../types/schemas';
import { TxAmount, TypeIcon, txTitle } from '../transactions/TxBits';
import { TYPE_LABELS } from '../transactions/TransactionEditor';
import { DeleteTransactionsDialog, useTransactionDeletion } from '../transactions/DeleteTransactions';

export function DayOverlay({ day, onClose, onNavigate }: { day: string | null; onClose: () => void; onNavigate: (key: string) => void }) {
  const snap = useLedger();
  const settings = useSettings();
  const { accountsById, categoriesById } = useDerived();
  const editor = useEditor();
  const fmt = useFormat();
  const [confirmDelete, setConfirmDelete] = useState<Transaction[] | null>(null);
  // Undo lives inside the overlay: while a modal is open the page's toasts are inert.
  const [deleted, setDeleted] = useState<{ day: string; txs: Transaction[] } | null>(null);
  const { restore } = useTransactionDeletion();
  const tz = settings.timeZone;
  const cur = settings.currency;

  const data = useMemo(() => {
    if (!day) return null;
    return {
      txs: transactionsOnDay(snap.transactions, day, tz),
      summary: daySummary(snap.transactions, snap.accounts, day, cur, tz),
    };
  }, [day, snap.transactions, snap.accounts, tz, cur]);

  const today = dayKey(new Date(), tz);
  const net = data?.summary.netCashFlowMinor ?? 0;
  const otherCurrency = data?.txs.some((t) => accountsById.get(t.accountId)?.currency !== cur) ?? false;
  const hasExcluded = data?.txs.some((t) => t.type === 'transfer' || t.type === 'adjustment') ?? false;
  // Entries dated before their account's opening balance date are not counted (see flowTransactions).
  const beforeOpening =
    data?.txs.filter((t) => {
      const a = accountsById.get(t.accountId);
      return a && Date.parse(t.occurredAt) < Date.parse(a.openingDate);
    }).length ?? 0;

  return (
    <>
      <Modal
        open={!!day}
        onClose={() => {
          setDeleted(null);
          onClose();
        }}
        sheet
        title={day ? longDayLabel(day) : ''}
        description={day === today ? 'Today' : day && day > today ? 'Upcoming day' : undefined}
        footer={
          <Button
            variant="accent"
            className="w-full !py-2.5 text-base"
            icon={<Plus className="size-4" aria-hidden />}
            onClick={() => day && editor.open({ draft: { occurredAt: defaultInstantOnDay(day, tz) } })}
          >
            Add Transaction
          </Button>
        }
      >
        {day && data && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <IconButton label="Previous day" onClick={() => onNavigate(addDays(day, -1))}>
                <ChevronLeft className="size-4" />
              </IconButton>
              <dl className="grid flex-1 grid-cols-3 gap-2 text-center" aria-label="Day totals">
                <div className="rounded-[10px] bg-surface-2 px-2 py-2">
                  <dt className="text-[0.6875rem] text-muted">Income</dt>
                  <dd className={cx('tnum text-sm font-semibold sm:text-base', data.summary.incomeMinor > 0 && 'text-ok')} data-testid="day-income">{fmt.money(data.summary.incomeMinor, cur)}</dd>
                </div>
                <div className="rounded-[10px] bg-surface-2 px-2 py-2">
                  <dt className="text-[0.6875rem] text-muted">Expenses</dt>
                  <dd className="tnum text-sm font-semibold sm:text-base" data-testid="day-expenses">{fmt.money(data.summary.netSpendingMinor, cur)}</dd>
                </div>
                <div className="rounded-[10px] bg-surface-2 px-2 py-2">
                  <dt className="text-[0.6875rem] text-muted">Net cash flow</dt>
                  <dd className={cx('tnum text-sm font-semibold sm:text-base', net < 0 ? 'text-bad' : net > 0 ? 'text-ok' : '')} data-testid="day-net">
                    {fmt.money(net, cur, { sign: true })}
                  </dd>
                </div>
              </dl>
              <IconButton label="Next day" onClick={() => onNavigate(addDays(day, 1))}>
                <ChevronRight className="size-4" />
              </IconButton>
            </div>
            {(data.summary.refundMinor > 0 || hasExcluded || otherCurrency || beforeOpening > 0) && (
              <p className="text-xs text-muted">
                {[
                  data.summary.refundMinor > 0 ? `Expenses are after ${fmt.money(data.summary.refundMinor, cur)} of refunds.` : null,
                  hasExcluded ? 'Transfers and adjustments are listed but not counted.' : null,
                  otherCurrency ? `Totals include ${cur} accounts only.` : null,
                  beforeOpening > 0
                    ? `${beforeOpening === 1 ? '1 entry is' : `${beforeOpening} entries are`} dated before ${beforeOpening === 1 ? 'its' : 'their'} account’s opening balance date, so ${beforeOpening === 1 ? 'it is' : 'they are'} not counted. Change the opening date in Accounts to include ${beforeOpening === 1 ? 'it' : 'them'}.`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
              </p>
            )}

            {deleted && deleted.day === day && (
              <div role="status" className="flex items-center justify-between gap-2 rounded-[10px] bg-surface-2 px-3 py-2 text-sm">
                <span>{deleted.txs.length === 1 ? 'Transaction deleted.' : `${deleted.txs.length} transactions deleted.`}</span>
                <Button
                  size="sm"
                  icon={<RotateCcw className="size-3.5" aria-hidden />}
                  onClick={() => {
                    void restore(deleted.txs);
                    setDeleted(null);
                  }}
                >
                  Undo
                </Button>
              </div>
            )}

            <section aria-labelledby="day-tx-title">
              <h3 id="day-tx-title" className="label mb-1.5">
                {data.txs.length ? `${data.txs.length} transaction${data.txs.length === 1 ? '' : 's'}` : 'Transactions'}
              </h3>
              {data.txs.length ? (
                <ul className="divide-y divide-rule rounded-[10px] border border-rule">
                  {data.txs.map((t) => {
                    const account = accountsById.get(t.accountId);
                    const cat = t.categoryId ? categoriesById.get(t.categoryId) : undefined;
                    const category =
                      t.type === 'transfer' || t.type === 'adjustment'
                        ? TYPE_LABELS[t.type]
                        : (cat?.name ?? (t.type === 'refund' ? 'Refund' : 'Uncategorised'));
                    const title = txTitle(t, accountsById);
                    return (
                      <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5">
                        <TypeIcon type={t.type} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{title}</span>
                          <span className="block truncate text-xs text-muted">
                            {[category, t.type !== 'transfer' ? account?.name : undefined, fmt.time(t.occurredAt)].filter(Boolean).join(' · ')}
                          </span>
                          {t.description && t.description !== title && <span className="mt-0.5 block truncate text-xs">{t.description}</span>}
                        </span>
                        <TxAmount tx={t} account={account} />
                        <span className="flex shrink-0 items-center max-sm:basis-full max-sm:justify-end">
                          <IconButton label={`Edit ${title}`} onClick={() => editor.open({ transaction: t })}>
                            <Pencil className="size-3.5" />
                          </IconButton>
                          <IconButton
                            label={`Duplicate ${title}`}
                            onClick={() =>
                              editor.open({
                                draft: { ...t, id: undefined, occurredAt: defaultInstantOnDay(day, tz), importFingerprint: undefined, recurringId: undefined, recurringDate: undefined },
                              })
                            }
                          >
                            <Copy className="size-3.5" />
                          </IconButton>
                          <IconButton label={`Delete ${title}`} className="hover:!text-bad" onClick={() => setConfirmDelete([t])}>
                            <Trash2 className="size-3.5" />
                          </IconButton>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="flex flex-col items-center rounded-[10px] border border-dashed border-rule px-4 py-8 text-center">
                  <CalendarDays className="size-7 text-muted" aria-hidden />
                  <p className="mt-2 text-sm font-medium">No transactions on this day</p>
                  <p className="mt-0.5 text-xs text-muted">Anything you add here is dated {fmt.dayKey(day)}.</p>
                </div>
              )}
            </section>
          </div>
        )}
      </Modal>
      <DeleteTransactionsDialog
        transactions={confirmDelete}
        undoToast={false}
        onClose={() => setConfirmDelete(null)}
        onDeleted={(txs) => day && setDeleted({ day, txs })}
      />
    </>
  );
}
