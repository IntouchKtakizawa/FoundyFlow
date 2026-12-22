import { useState } from 'react';
import { useLedger, useService } from '../../app/StoreContext';
import { useToast } from '../../components/Toast';
import { Modal } from '../../components/Modal';
import { Button, Field, Select } from '../../components/ui';
import type { Transaction } from '../../types/schemas';

export function BulkCategorise({ open, onClose, txs, onDone }: { open: boolean; onClose: () => void; txs: Transaction[]; onDone: () => void }) {
  const snap = useLedger();
  const service = useService();
  const toast = useToast();
  const [cat, setCat] = useState('');
  const [busy, setBusy] = useState(false);
  const eligible = txs.filter((t) => t.type !== 'transfer' && t.type !== 'adjustment');
  const kinds = new Set(eligible.map((t) => (t.type === 'income' ? 'income' : 'expense')));
  const options = snap.categories.filter((c) => !c.archived && (kinds.size !== 1 || kinds.has(c.kind)));
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Categorise transactions"
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!eligible.length}
            onClick={async () => {
              setBusy(true);
              try {
                await service.bulkCategorise(eligible, cat || undefined);
                toast.success(`Updated ${eligible.length} transaction${eligible.length === 1 ? '' : 's'}`);
                onDone();
                onClose();
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'Could not update');
              } finally {
                setBusy(false);
              }
            }}
          >
            Apply
          </Button>
        </>
      }
    >
      <Field label="Category" htmlFor="bulk-cat" hint={eligible.length < txs.length ? `${txs.length - eligible.length} transfers/adjustments will be skipped.` : undefined}>
        <Select id="bulk-cat" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Uncategorised</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>{c.name} ({c.kind})</option>
          ))}
        </Select>
      </Field>
    </Modal>
  );
}
