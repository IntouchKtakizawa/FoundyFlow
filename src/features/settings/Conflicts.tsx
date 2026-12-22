/** Edits the server rejected, described in plain words so the user can choose which version to keep. */
import { RefreshCw } from 'lucide-react';
import { useLedger, useService, useStoreContext, useSync } from '../../app/StoreContext';
import { useToast } from '../../components/Toast';
import { Button, Card, InfoNote } from '../../components/ui';
import type { LedgerSnapshot } from '../../db/types';
import type { CollectionName } from '../../types/schemas';

const KIND_LABEL: Record<CollectionName, string> = {
  accounts: 'Account',
  transactions: 'Transaction',
  categories: 'Category',
  rules: 'Merchant rule',
  budgets: 'Budget',
  recurring: 'Recurring item',
  goals: 'Savings goal',
  templates: 'Template',
  reconciliations: 'Reconciliation',
  findingStates: 'Audit finding',
  auditLog: 'History entry',
  settings: 'Preferences',
};

const HIDDEN = new Set(['id', 'rev', 'createdAt', 'updatedAt']);

type Stored = { id: string; rev: number } & Record<string, unknown>;

function savedVersion(snap: LedgerSnapshot, collection: CollectionName, id: string): Stored | undefined {
  if (collection === 'settings') return (snap.settings ?? undefined) as Stored | undefined;
  return (snap[collection] as unknown as Stored[]).find((x) => x.id === id);
}

const show = (v: unknown) => (v === undefined ? 'not set' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const fieldName = (k: string) => k.replace(/Minor$/, ' (minor units)').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

export function Conflicts() {
  const { store } = useStoreContext();
  const { conflicts } = useSync();
  const snap = useLedger();
  const service = useService();
  const toast = useToast();
  if (!conflicts.length) return null;

  return (
    <Card title="Changes that were not saved" id="priv-conflicts" className="lg:col-span-2">
      <InfoNote tone="warn">
        These edits from this device were rejected because the same item was changed elsewhere first (or the change was invalid). Nothing was overwritten. Compare and choose which version to keep.
      </InfoNote>
      <ul className="mt-3 space-y-3">
        {conflicts.map((c) => {
          const current = savedVersion(snap, c.collection, c.entityId);
          const mine = c.attempted as Record<string, unknown>;
          const title = [mine.name, mine.merchant, mine.description, mine.pattern, mine.summary].find((v) => typeof v === 'string' && v);
          const fields = [...new Set([...Object.keys(mine), ...Object.keys(current ?? {})])].filter(
            (k) => !HIDDEN.has(k) && (!current || show(mine[k]) !== show(current[k])),
          );
          return (
            <li key={c.id} className="rounded-[var(--radius-brand)] border border-rule p-3">
              <p className="text-sm font-medium">
                {KIND_LABEL[c.collection]}
                {typeof title === 'string' && <> · {title}</>}
              </p>
              <p className="text-xs text-muted">{c.reason}</p>
              {!current && <p className="mt-2 text-xs text-warn">The saved version no longer exists. Keeping your edit creates it again.</p>}
              {fields.length > 0 ? (
                <div className="mt-2 overflow-x-auto">
                  <table className="table">
                    <thead>
                      <tr><th>Field</th><th>Your edit</th><th>Currently saved</th></tr>
                    </thead>
                    <tbody>
                      {fields.map((k) => (
                        <tr key={k}>
                          <td className="text-muted">{fieldName(k)}</td>
                          <td className="break-all">{show(mine[k])}</td>
                          <td className="break-all">{current ? show(current[k]) : 'deleted'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted">Both versions now hold the same values.</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  icon={<RefreshCw className="size-3.5" />}
                  disabled={c.collection === 'auditLog'}
                  onClick={() =>
                    void service
                      .reapplyConflict(c, current)
                      .then(() => toast.success('Your edit was applied'))
                      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not apply'))
                  }
                >
                  Keep my edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => store.dismissConflict(c.id)}>Keep saved version</Button>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
