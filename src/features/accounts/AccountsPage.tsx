import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Archive, ArchiveRestore, Landmark, Pencil, Plus, Scale, Trash2 } from 'lucide-react';
import { useDerived, useLedger, useService } from '../../app/StoreContext';
import { useEditor } from '../../app/AppContexts';
import { useFormat } from '../../hooks/useFormat';
import { useToast } from '../../components/Toast';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { Badge, Button, Card, EmptyState, IconButton, PageHeader, Tabs } from '../../components/ui';
import { Icon } from '../../components/Icon';
import type { Account } from '../../types/schemas';
import { ACCOUNT_TYPE_LABELS } from '../../domain/defaults';
import { runningBalances, totalsByCurrency, touchesAccount } from '../../domain/ledger';
import { AccountForm } from './AccountForm';
import { readableInk } from './readableInk';
import { TxAmount, TypeIcon, txTitle } from '../transactions/TxBits';

export default function AccountsPage() {
  const snap = useLedger();
  const { balances, accountsById } = useDerived();
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const [editing, setEditing] = useState<Account | 'new' | null>(null);
  const [viewing, setViewing] = useState<Account | null>(null);
  const [deleting, setDeleting] = useState<Account | null>(null);

  useEffect(() => {
    if (params.get('new') === '1') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- consumes a one-shot URL flag and removes it
      setEditing('new');
      params.delete('new');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const list = snap.accounts.filter((a) => (tab === 'active' ? !a.archived : a.archived)).sort((a, b) => a.name.localeCompare(b.name));
  const totals = useMemo(() => totalsByCurrency(snap.accounts, balances), [snap.accounts, balances]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of snap.transactions) {
      m.set(t.accountId, (m.get(t.accountId) ?? 0) + 1);
      if (t.toAccountId) m.set(t.toAccountId, (m.get(t.toAccountId) ?? 0) + 1);
    }
    return m;
  }, [snap.transactions]);

  const archive = async (a: Account, archived: boolean) => {
    try {
      await service.updateAccount(a, { archived });
      toast.success(archived ? `“${a.name}” archived. Its history is kept.` : `“${a.name}” restored`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update');
    }
  };

  return (
    <>
      <PageHeader
        title="Accounts"
        description="Balances are calculated from each opening balance plus everything you record."
        actions={<Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => setEditing('new')}>New account</Button>}
      />
      {totals.size > 0 && (
        <div className="mb-4 flex flex-wrap gap-3">
          {[...totals].map(([cur, v]) => (
            <div key={cur} className="card px-4 py-3">
              <p className="label">Total {cur}</p>
              <p className="tnum text-xl font-semibold">{fmt.money(v, cur)}</p>
            </div>
          ))}
        </div>
      )}
      <Tabs label="Account status" value={tab} onChange={setTab} items={[{ value: 'active', label: `Active (${snap.accounts.filter((a) => !a.archived).length})` }, { value: 'archived', label: `Archived (${snap.accounts.filter((a) => a.archived).length})` }]} />
      <div className="mt-4">
        {list.length === 0 ? (
          <Card>
            <EmptyState icon={<Landmark className="size-8" />} title={tab === 'active' ? 'No accounts yet' : 'No archived accounts'} action={tab === 'active' && <Button variant="primary" onClick={() => setEditing('new')}>Create an account</Button>}>
              {tab === 'active' && 'Add a bank account such as SCB and a separate account for physical cash.'}
            </EmptyState>
          </Card>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {list.map((a) => {
              const bal = balances.get(a.id) ?? 0;
              return (
                <li key={a.id} className="card animate-enter flex flex-col overflow-hidden">
                  {/* Wallet-style face. Text is pure black or white, whichever reads better on the account colour. */}
                  <button
                    type="button"
                    className="flex min-h-44 flex-1 flex-col justify-between gap-6 p-4 text-left transition-[filter] hover:brightness-105 focus-visible:-outline-offset-4 focus-visible:outline-current"
                    style={{ background: a.color, color: readableInk(a.color) }}
                    onClick={() => setViewing(a)}
                  >
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate text-base font-semibold">{a.name}</span>
                        <span className="block truncate text-xs">
                          {ACCOUNT_TYPE_LABELS[a.type]}
                          {a.institution ? ` · ${a.institution}` : ''} · {a.currency}
                        </span>
                      </span>
                      <Icon name={a.icon} className="size-6 shrink-0" />
                    </span>
                    <span>
                      <span className="tnum block break-words text-3xl font-semibold tracking-tight">{fmt.money(bal, a.currency)}</span>
                      <span className="block text-xs">
                        {bal < 0 ? 'Below zero · ' : ''}
                        {counts.get(a.id) ?? 0} transactions · opened {fmt.date(a.openingDate)}
                      </span>
                    </span>
                  </button>
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    <Button size="sm" variant="ghost" icon={<Scale className="size-3.5" />} onClick={() => navigate(`/audit?reconcile=${a.id}`)}>Reconcile</Button>
                    <span className="flex-1" />
                    <IconButton label={`Edit ${a.name}`} onClick={() => setEditing(a)}><Pencil className="size-4" /></IconButton>
                    {a.archived ? (
                      <IconButton label={`Restore ${a.name}`} onClick={() => void archive(a, false)}><ArchiveRestore className="size-4" /></IconButton>
                    ) : (
                      <IconButton label={`Archive ${a.name}`} onClick={() => void archive(a, true)}><Archive className="size-4" /></IconButton>
                    )}
                    <IconButton label={`Delete ${a.name}`} onClick={() => setDeleting(a)}><Trash2 className="size-4" /></IconButton>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'New account' : 'Edit account'} size="lg">
        {editing && (
          <AccountForm
            account={editing === 'new' ? undefined : editing}
            onCancel={() => setEditing(null)}
            onDone={(a) => {
              toast.success(editing === 'new' ? `“${a.name}” created` : 'Account updated');
              setEditing(null);
            }}
          />
        )}
      </Modal>

      {viewing && <AccountDetail account={accountsById.get(viewing.id) ?? viewing} onClose={() => setViewing(null)} />}

      <ConfirmDialog
        open={!!deleting}
        title={`Delete “${deleting?.name}”?`}
        danger
        confirmLabel="Delete account"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await service.deleteAccount(deleting, snap.transactions);
          toast.success('Account deleted');
        }}
      >
        {deleting && (counts.get(deleting.id) ?? 0) > 0 ? (
          <p>
            This account has {counts.get(deleting.id)} transactions, so it can’t be deleted without losing history. <strong>Archive it instead</strong>: it disappears from forms but every record stays.
          </p>
        ) : (
          <p>This account has no transactions. Deleting it cannot be undone.</p>
        )}
      </ConfirmDialog>
    </>
  );
}

function AccountDetail({ account, onClose }: { account: Account; onClose: () => void }) {
  const snap = useLedger();
  const { accountsById, balances } = useDerived();
  const editor = useEditor();
  const fmt = useFormat();
  const rows = useMemo(() => runningBalances(account, snap.transactions.filter((t) => touchesAccount(t, account.id))).reverse(), [account, snap.transactions]);
  const excluded = snap.transactions.filter((t) => touchesAccount(t, account.id) && Date.parse(t.occurredAt) < Date.parse(account.openingDate)).length;
  const lastRecon = snap.reconciliations.find((r) => r.accountId === account.id);
  return (
    <Modal open onClose={onClose} title={account.name} description={`${ACCOUNT_TYPE_LABELS[account.type]} · ${account.currency}`} size="lg">
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div>
          <p className="label">Current balance</p>
          <p className="tnum text-xl font-semibold">{fmt.money(balances.get(account.id) ?? 0, account.currency)}</p>
        </div>
        <div>
          <p className="label">Opening balance</p>
          <p className="tnum">{fmt.money(account.openingBalanceMinor, account.currency)}</p>
          <p className="text-xs text-muted">{fmt.date(account.openingDate)}</p>
        </div>
        <div>
          <p className="label">Last reconciled</p>
          {lastRecon ? (
            <p className="text-sm">
              {fmt.date(lastRecon.asOf)} <Badge tone={lastRecon.status === 'discrepancy' ? 'bad' : 'ok'}>{lastRecon.status}</Badge>
            </p>
          ) : (
            <p className="text-sm text-muted">Never</p>
          )}
        </div>
      </div>
      {account.notes && <p className="mb-3 whitespace-pre-wrap text-sm text-muted">{account.notes}</p>}
      {excluded > 0 && <p className="mb-3 text-xs text-warn">{excluded} transaction(s) dated before the opening date are excluded from this balance.</p>}
      {rows.length === 0 ? (
        <EmptyState title="No transactions on this account yet" />
      ) : (
        <div className="max-h-[50vh] overflow-y-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Details</th>
                <th className="text-right">Amount</th>
                <th className="text-right">Balance</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 300).map(({ tx, balanceMinor }) => (
                <tr key={tx.id} className="cursor-pointer" onClick={() => { onClose(); editor.open({ transaction: tx }); }}>
                  <td className="whitespace-nowrap text-muted">{fmt.date(tx.occurredAt)}</td>
                  <td>
                    <span className="flex items-center gap-2">
                      <TypeIcon type={tx.type} />
                      <span className="truncate">{txTitle(tx, accountsById)}</span>
                    </span>
                  </td>
                  <td className="num"><TxAmount tx={tx} account={account} perspective={account.id} /></td>
                  <td className={`num ${balanceMinor < 0 ? 'text-bad' : ''}`}>{fmt.money(balanceMinor, account.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 300 && <p className="p-2 text-xs text-muted">Showing the latest 300. Use Reports → Account statement for the full history.</p>}
        </div>
      )}
    </Modal>
  );
}
