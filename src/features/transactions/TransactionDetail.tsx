import { Copy, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { refundCategory } from '../../domain/analytics';
import { useDerived, useLedger } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Modal } from '../../components/Modal';
import { Badge, Button, IconButton } from '../../components/ui';
import type { Transaction } from '../../types/schemas';
import { TYPE_LABELS } from './TransactionEditor';
import { TxAmount, TypeIcon, txTitle } from './TxBits';

export function TransactionDetail({
  tx,
  isDuplicate,
  onClose,
  onEdit,
  onDelete,
  onDuplicate,
  onRefund,
}: {
  tx: Transaction;
  isDuplicate: boolean;
  onClose: () => void;
  onEdit: (t: Transaction) => void;
  onDelete: (t: Transaction) => void;
  onDuplicate: (t: Transaction) => void;
  onRefund: (t: Transaction) => void;
}) {
  const snap = useLedger();
  const { accountsById, categoriesById } = useDerived();
  const fmt = useFormat();
  const account = accountsById.get(tx.accountId);
  const to = tx.toAccountId ? accountsById.get(tx.toAccountId) : undefined;
  const original = tx.refundOf ? snap.transactions.find((t) => t.id === tx.refundOf) : undefined;
  const refunds = snap.transactions.filter((t) => t.refundOf === tx.id);
  const history = snap.auditLog.filter((l) => l.entityId === tx.id);
  const categoryId = tx.type === 'refund' ? refundCategory(tx, new Map(snap.transactions.map((t) => [t.id, t]))) : tx.categoryId;
  const rows: [string, React.ReactNode][] = [
    ['Type', TYPE_LABELS[tx.type]],
    ['Amount', <TxAmount key="a" tx={tx} account={account} />],
    ['Date', fmt.dateTime(tx.occurredAt)],
    [tx.type === 'transfer' ? 'From' : 'Account', account?.name ?? 'Unknown account'],
    ...(tx.type === 'transfer' ? ([['To', to?.name ?? 'Unknown account']] as [string, React.ReactNode][]) : []),
    ...(tx.toAmountMinor !== undefined && to ? ([['Received', fmt.money(tx.toAmountMinor, to.currency)]] as [string, React.ReactNode][]) : []),
    ...(tx.type !== 'transfer' && tx.type !== 'adjustment' ? ([['Category', categoryId ? (categoriesById.get(categoryId)?.name ?? 'Deleted category') : 'Uncategorised']] as [string, React.ReactNode][]) : []),
    ...(tx.merchant ? ([[tx.type === 'income' ? 'Source' : 'Merchant', tx.merchant]] as [string, React.ReactNode][]) : []),
    ...(tx.description ? ([['Description', tx.description]] as [string, React.ReactNode][]) : []),
    ...(tx.notes ? ([['Notes', <span key="n" className="whitespace-pre-wrap">{tx.notes}</span>]] as [string, React.ReactNode][]) : []),
    ...(tx.tags.length ? ([['Tags', tx.tags.map((t) => `#${t}`).join(' ')]] as [string, React.ReactNode][]) : []),
    ...(original ? ([['Refund of', `${original.merchant ?? 'Expense'} · ${fmt.date(original.occurredAt)} · ${fmt.money(original.amountMinor, account?.currency)}`]] as [string, React.ReactNode][]) : []),
    ...(refunds.length ? ([['Refunded', refunds.map((r) => fmt.money(r.amountMinor, account?.currency)).join(', ')]] as [string, React.ReactNode][]) : []),
    ...(tx.recurringId ? ([['Recurring', snap.recurring.find((r) => r.id === tx.recurringId)?.name ?? 'Schedule removed']] as [string, React.ReactNode][]) : []),
    ['Recorded', fmt.dateTime(tx.createdAt)],
    ['Last changed', `${fmt.dateTime(tx.updatedAt)} (revision ${tx.rev})`],
  ];
  return (
    <Modal
      open
      sheet
      onClose={onClose}
      title="Transaction details"
      footer={
        <>
          <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={() => onDelete(tx)}>Delete</Button>
          <span className="flex-1" />
          {tx.type === 'expense' && <Button icon={<RotateCcw className="size-4" />} onClick={() => onRefund(tx)}>Record refund</Button>}
          <IconButton label="Duplicate as new" onClick={() => onDuplicate(tx)}><Copy className="size-4" /></IconButton>
          <Button variant="primary" icon={<Pencil className="size-4" />} onClick={() => onEdit(tx)}>Edit</Button>
        </>
      }
    >
      <div className="mb-4 flex items-center gap-3">
        <TypeIcon type={tx.type} />
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{txTitle(tx, accountsById)}</p>
          {tx.type === 'adjustment' && <Badge tone="warn">Balance adjustment · excluded from income and spending</Badge>}
          {tx.type === 'transfer' && <Badge tone="blue">Transfer · not income or spending</Badge>}
          {isDuplicate && <Badge tone="warn">Possible duplicate</Badge>}
        </div>
      </div>
      <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
      {history.length > 0 && (
        <div className="mt-5 border-t border-rule pt-3">
          <p className="label mb-2">History on this device’s log</p>
          <ul className="space-y-1 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex gap-2">
                <span className="w-36 shrink-0 text-muted">{fmt.dateTime(h.at)}</span>
                <span>{h.summary}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
