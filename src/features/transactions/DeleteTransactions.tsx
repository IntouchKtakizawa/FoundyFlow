/** Confirmed transaction deletion with undo, shared by every screen that deletes. */
import { useCallback } from 'react';
import { useService } from '../../app/StoreContext';
import { useToast } from '../../components/Toast';
import { ConfirmDialog } from '../../components/Modal';
import type { Transaction } from '../../types/schemas';

export function useTransactionDeletion() {
  const service = useService();
  const toast = useToast();
  const restore = useCallback(
    (txs: Transaction[]) =>
      service
        .restoreTransactions(txs)
        .then(() => toast.success('Restored'))
        .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not restore')),
    [service, toast],
  );
  /**
   * Delete, then offer Undo in a toast. Pass `undoToast: false` when the caller
   * shows its own Undo, e.g. inside a modal, where the page's toasts are inert.
   */
  const remove = useCallback(
    async (txs: Transaction[], opts: { undoToast?: boolean } = {}) => {
      await service.deleteTransactions(txs);
      const msg = `${txs.length === 1 ? 'Transaction' : `${txs.length} transactions`} deleted`;
      if (opts.undoToast === false) toast.success(msg);
      else toast.success(msg, { label: 'Undo', run: () => void restore(txs) });
    },
    [service, toast, restore],
  );
  return { remove, restore };
}

export function DeleteTransactionsDialog({
  transactions,
  onClose,
  onDeleted,
  undoToast = true,
}: {
  transactions: Transaction[] | null;
  onClose: () => void;
  onDeleted?: (deleted: Transaction[]) => void;
  undoToast?: boolean;
}) {
  const { remove } = useTransactionDeletion();
  return (
    <ConfirmDialog
      open={!!transactions}
      title={transactions && transactions.length > 1 ? `Delete ${transactions.length} transactions?` : 'Delete this transaction?'}
      confirmLabel="Delete"
      danger
      onClose={onClose}
      onConfirm={async () => {
        const txs = transactions ?? [];
        await remove(txs, { undoToast });
        onDeleted?.(txs);
      }}
    >
      <p>Balances and reports will update immediately. You can undo straight after deleting, and the deletion is recorded in the audit history.</p>
    </ConfirmDialog>
  );
}
