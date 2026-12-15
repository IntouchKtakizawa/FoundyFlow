import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, Copy, Download, Filter, Pencil, Plus, RotateCcw, Search, Tags, Trash2, TriangleAlert, X } from 'lucide-react';
import { useEditor, useRange } from '../../app/AppContexts';
import { useDerived, useLedger, useService, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { useToast } from '../../components/Toast';
import { Modal, ConfirmDialog } from '../../components/Modal';
import { Badge, Button, Card, EmptyState, Field, IconButton, Input, PageHeader, Select, cx } from '../../components/ui';
import { TRANSACTION_TYPES, type Transaction } from '../../types/schemas';
import { inRange, RANGE_LABELS } from '../../lib/dates';
import { parseMoney } from '../../lib/money';
import { findDuplicateGroups } from '../../domain/duplicates';
import { transactionsToCsv } from '../../lib/csv';
import { downloadText } from '../../lib/download';
import { TYPE_LABELS } from './TransactionEditor';
import { TxAmount, TxListItem, TypeIcon, txTitle } from './TxBits';

type SortKey = 'date' | 'amount' | 'title' | 'category' | 'account';
const PAGE_SIZE = 50;

export default function TransactionsPage() {
  const snap = useLedger();
  const settings = useSettings();
  const { accountsById, categoriesById } = useDerived();
  const { range, preset } = useRange();
  const editor = useEditor();
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const [params, setParams] = useSearchParams();
  const searchRef = useRef<HTMLInputElement>(null);

  const [q, setQ] = useState('');
  const [account, setAccount] = useState(params.get('account') ?? '');
  const [category, setCategory] = useState(params.get('category') ?? '');
  const [type, setType] = useState('');
  const [minAmt, setMinAmt] = useState('');
  const [maxAmt, setMaxAmt] = useState('');
  const [onlyIds, setOnlyIds] = useState<string[] | null>(() => params.get('ids')?.split(',').filter(Boolean) ?? null);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' });
  const [paging, setPaging] = useState<{ key: string; page: number }>({ key: '', page: 0 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<Transaction | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Transaction[] | null>(null);
  const [bulkCat, setBulkCat] = useState(false);

  useEffect(() => {
    if (params.get('focus') === 'search') {
      searchRef.current?.focus();
      params.delete('focus');
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const dupIds = useMemo(() => new Set(findDuplicateGroups(snap.transactions).flat().map((t) => t.id)), [snap.transactions]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const min = minAmt ? parseMoney(minAmt, settings.currency) : null;
    const max = maxAmt ? parseMoney(maxAmt, settings.currency) : null;
    const idSet = onlyIds ? new Set(onlyIds) : null;
    const rows = snap.transactions.filter((t) => {
      if (idSet) return idSet.has(t.id);
      if (!inRange(t.occurredAt, range)) return false;
      if (account && t.accountId !== account && t.toAccountId !== account) return false;
      if (category === '__none__' ? !!t.categoryId || t.type === 'transfer' || t.type === 'adjustment' : category && t.categoryId !== category) return false;
      if (type && t.type !== type) return false;
      const abs = Math.abs(t.amountMinor);
      if (min?.ok && abs < min.minor) return false;
      if (max?.ok && abs > max.minor) return false;
      if (needle) {
        const hay = `${t.merchant ?? ''} ${t.description ?? ''} ${t.notes ?? ''} ${t.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    const dir = sort.dir === 'asc' ? 1 : -1;
    const key = (t: Transaction): string | number => {
      switch (sort.key) {
        case 'amount':
          return Math.abs(t.amountMinor);
        case 'title':
          return txTitle(t, accountsById).toLowerCase();
        case 'category':
          return (t.categoryId ? categoriesById.get(t.categoryId)?.name : '') ?? '';
        case 'account':
          return accountsById.get(t.accountId)?.name ?? '';
        default:
          return t.occurredAt;
      }
    };
    return [...rows].sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return (ka < kb ? -1 : ka > kb ? 1 : 0) * dir || (a.occurredAt < b.occurredAt ? 1 : -1);
    });
  }, [snap.transactions, q, account, category, type, minAmt, maxAmt, range, sort, accountsById, categoriesById, settings.currency, onlyIds]);

  // Any change to the filters or sort returns to the first page.
  const filterKey = JSON.stringify([q, account, category, type, minAmt, maxAmt, range.fromKey, range.toKey, sort, onlyIds]);
  const page = paging.key === filterKey ? paging.page : 0;
  const setPage = (fn: (p: number) => number) => setPaging({ key: filterKey, page: fn(page) });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const selectedTxs = filtered.filter((t) => selected.has(t.id));
  const activeFilters = [account, category, type, minAmt, maxAmt].filter(Boolean).length;

  const deleteWithUndo = async (txs: Transaction[]) => {
    await service.deleteTransactions(txs);
    setSelected(new Set());
    setDetail(null);
    toast.success(`${txs.length === 1 ? 'Transaction' : `${txs.length} transactions`} deleted`, {
      label: 'Undo',
      run: () => {
        service
          .restoreTransactions(txs)
          .then(() => toast.success('Restored'))
          .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not restore'));
      },
    });
  };

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'date' || key === 'amount' ? 'desc' : 'asc' }));
  return (
    <>
      <PageHeader
        title="Transactions"
        description={onlyIds ? 'Showing transactions linked to an audit finding.' : `${filtered.length} in ${RANGE_LABELS[preset].toLowerCase()}`}
        actions={
          <>
            <Button
              icon={<Download className="size-4" aria-hidden />}
              disabled={!filtered.length}
              onClick={() => downloadText(`foundyledger-transactions-${fmt.today()}.csv`, transactionsToCsv(filtered, snap.accounts, snap.categories, settings.timeZone), 'text/csv')}
            >
              Export CSV
            </Button>
            <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => editor.open()}>
              Add
            </Button>
          </>
        }
      />
      {onlyIds && (
        <div className="mb-3 flex items-center gap-2 rounded-[3px] bg-wash px-3 py-2 text-sm">
          <span className="flex-1">Filtered to {onlyIds.length} related transaction{onlyIds.length === 1 ? '' : 's'}.</span>
          <Button size="sm" onClick={() => { setOnlyIds(null); params.delete('ids'); setParams(params, { replace: true }); }}>
            Show all
          </Button>
        </div>
      )}
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input ref={searchRef} type="search" aria-label="Search merchant, description or notes" placeholder="Search merchant, description, notes…  ( / )" className="!pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button icon={<Filter className="size-4" aria-hidden />} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
          Filters{activeFilters ? ` (${activeFilters})` : ''}
        </Button>
      </div>
      {showFilters && (
        <Card className="mb-3" bodyClassName="grid gap-3 p-3 sm:grid-cols-3 lg:grid-cols-6">
          <Field label="Account" htmlFor="f-account" className="lg:col-span-2">
            <Select id="f-account" value={account} onChange={(e) => setAccount(e.target.value)}>
              <option value="">All accounts</option>
              {snap.accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Category" htmlFor="f-category">
            <Select id="f-category" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              <option value="__none__">Uncategorised</option>
              {snap.categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({c.kind})</option>
              ))}
            </Select>
          </Field>
          <Field label="Type" htmlFor="f-type">
            <Select id="f-type" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">All types</option>
              {TRANSACTION_TYPES.map((t) => (
                <option key={t} value={t}>{TYPE_LABELS[t]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Min amount" htmlFor="f-min">
            <Input id="f-min" inputMode="decimal" value={minAmt} onChange={(e) => setMinAmt(e.target.value)} />
          </Field>
          <Field label="Max amount" htmlFor="f-max">
            <Input id="f-max" inputMode="decimal" value={maxAmt} onChange={(e) => setMaxAmt(e.target.value)} />
          </Field>
          {activeFilters > 0 && (
            <div className="sm:col-span-3 lg:col-span-6">
              <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => { setAccount(''); setCategory(''); setType(''); setMinAmt(''); setMaxAmt(''); }}>
                Clear filters
              </Button>
            </div>
          )}
        </Card>
      )}

      {selected.size > 0 && (
        <div className="sticky top-14 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-[3px] border border-blue bg-wash px-3 py-2 text-sm">
          <span className="flex-1 font-medium">{selected.size} selected</span>
          <Button size="sm" icon={<Tags className="size-3.5" />} onClick={() => setBulkCat(true)}>Categorise</Button>
          <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirmDelete(selectedTxs)}>Delete</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      <Card bodyClassName="p-0">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="size-7" />}
            title={snap.transactions.length ? 'No transactions match' : 'No transactions yet'}
            action={!snap.transactions.length && <Button variant="primary" onClick={() => editor.open()}>Add your first transaction</Button>}
          >
            {snap.transactions.length ? 'Try a different search, filter or date range.' : 'Record income, expenses and transfers as they happen.'}
          </EmptyState>
        ) : (
          <>
            <ul className="p-2 md:hidden">
              {visible.map((t) => (
                <TxListItem key={t.id} tx={t} accounts={accountsById} categories={categoriesById} onClick={() => setDetail(t)} />
              ))}
            </ul>
            <div className="hidden overflow-x-auto md:block">
              <table className="table">
                <thead>
                  <tr>
                    <th className="w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all on this page"
                        className="size-4 accent-[var(--blue)]"
                        checked={visible.length > 0 && visible.every((t) => selected.has(t.id))}
                        onChange={(e) => setSelected((s) => { const n = new Set(s); visible.forEach((t) => (e.target.checked ? n.add(t.id) : n.delete(t.id))); return n; })}
                      />
                    </th>
                    <SortHeader sort={sort} onSort={toggleSort} k="date">Date</SortHeader>
                    <SortHeader sort={sort} onSort={toggleSort} k="title">Merchant / details</SortHeader>
                    <SortHeader sort={sort} onSort={toggleSort} k="category">Category</SortHeader>
                    <SortHeader sort={sort} onSort={toggleSort} k="account">Account</SortHeader>
                    <SortHeader sort={sort} onSort={toggleSort} k="amount" className="text-right">Amount</SortHeader>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((t) => {
                    const cat = t.categoryId ? categoriesById.get(t.categoryId) : undefined;
                    return (
                      <tr key={t.id} className={cx('cursor-pointer', selected.has(t.id) && 'bg-wash')} onClick={() => setDetail(t)}>
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${txTitle(t, accountsById)}`}
                            className="size-4 accent-[var(--blue)]"
                            checked={selected.has(t.id)}
                            onChange={(e) => setSelected((s) => { const n = new Set(s); if (e.target.checked) n.add(t.id); else n.delete(t.id); return n; })}
                          />
                        </td>
                        <td className="whitespace-nowrap text-muted">
                          {fmt.date(t.occurredAt)}
                          <span className="block text-xs">{fmt.time(t.occurredAt)}</span>
                        </td>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <TypeIcon type={t.type} />
                            <div className="min-w-0">
                              <p className="truncate font-medium">{txTitle(t, accountsById)}</p>
                              <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                                {t.type !== 'expense' && t.type !== 'income' && <span>{TYPE_LABELS[t.type]}</span>}
                                {t.description && t.merchant && <span className="truncate">{t.description}</span>}
                                {t.tags.slice(0, 3).map((tag) => <span key={tag} className="chip !py-0 !text-[0.6875rem]">#{tag}</span>)}
                                {dupIds.has(t.id) && <Badge tone="warn"><TriangleAlert className="size-3" /> Possible duplicate</Badge>}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td>{t.type === 'transfer' || t.type === 'adjustment' ? <span className="text-muted">—</span> : cat ? cat.name : <span className="text-muted">Uncategorised</span>}</td>
                        <td className="text-muted">{accountsById.get(t.accountId)?.name ?? 'Unknown'}</td>
                        <td className="num"><TxAmount tx={t} account={accountsById.get(t.accountId)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <nav className="flex items-center justify-between border-t border-rule px-3 py-2 text-sm" aria-label="Pagination">
                <span className="text-muted">
                  {current * PAGE_SIZE + 1}–{Math.min(filtered.length, (current + 1) * PAGE_SIZE)} of {filtered.length}
                </span>
                <div className="flex gap-1">
                  <Button size="sm" disabled={current === 0} onClick={() => setPage(() => current - 1)}>Previous</Button>
                  <Button size="sm" disabled={current >= pages - 1} onClick={() => setPage(() => current + 1)}>Next</Button>
                </div>
              </nav>
            )}
          </>
        )}
      </Card>

      {detail && (
        <TransactionDetail
          tx={snap.transactions.find((t) => t.id === detail.id) ?? detail}
          isDuplicate={dupIds.has(detail.id)}
          onClose={() => setDetail(null)}
          onEdit={(t) => { setDetail(null); editor.open({ transaction: t }); }}
          onDelete={(t) => setConfirmDelete([t])}
          onDuplicate={(t) => { setDetail(null); editor.open({ draft: { ...t, id: undefined, occurredAt: new Date().toISOString(), importFingerprint: undefined, recurringId: undefined, recurringDate: undefined } }); }}
          onRefund={(t) => { setDetail(null); editor.open({ draft: { type: 'refund', accountId: t.accountId, refundOf: t.id, merchant: t.merchant, amountMinor: t.amountMinor } }); }}
        />
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title={confirmDelete && confirmDelete.length > 1 ? `Delete ${confirmDelete.length} transactions?` : 'Delete this transaction?'}
        confirmLabel="Delete"
        danger
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => deleteWithUndo(confirmDelete ?? [])}
      >
        <p>Balances and reports will update immediately. You can undo straight after deleting, and the deletion is recorded in the audit history.</p>
      </ConfirmDialog>

      <BulkCategorise open={bulkCat} onClose={() => setBulkCat(false)} txs={selectedTxs} onDone={() => setSelected(new Set())} />
    </>
  );
}

function BulkCategorise({ open, onClose, txs, onDone }: { open: boolean; onClose: () => void; txs: Transaction[]; onDone: () => void }) {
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

function TransactionDetail({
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
  const rows: [string, React.ReactNode][] = [
    ['Type', TYPE_LABELS[tx.type]],
    ['Amount', <TxAmount key="a" tx={tx} account={account} />],
    ['Date', fmt.dateTime(tx.occurredAt)],
    [tx.type === 'transfer' ? 'From' : 'Account', account?.name ?? 'Unknown account'],
    ...(tx.type === 'transfer' ? ([['To', to?.name ?? 'Unknown account']] as [string, React.ReactNode][]) : []),
    ...(tx.toAmountMinor !== undefined && to ? ([['Received', fmt.money(tx.toAmountMinor, to.currency)]] as [string, React.ReactNode][]) : []),
    ...(tx.type !== 'transfer' && tx.type !== 'adjustment' ? ([['Category', tx.categoryId ? (categoriesById.get(tx.categoryId)?.name ?? 'Deleted category') : 'Uncategorised']] as [string, React.ReactNode][]) : []),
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

function SortHeader({
  k,
  children,
  className,
  sort,
  onSort,
}: {
  k: SortKey;
  children: string;
  className?: string;
  sort: { key: SortKey; dir: 'asc' | 'desc' };
  onSort: (k: SortKey) => void;
}) {
  return (
    <th className={className} aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-ink" onClick={() => onSort(k)}>
        {children}
        {sort.key === k && (sort.dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
      </button>
    </th>
  );
}
