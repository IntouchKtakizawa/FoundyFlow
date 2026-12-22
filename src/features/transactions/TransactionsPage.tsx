import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useSearchParams } from 'react-router';
import { ArrowDown, ArrowUp, BookmarkPlus, Copy, Download, Pencil, Plus, Search, SlidersHorizontal, Tags, Trash2, TriangleAlert } from 'lucide-react';
import { useEditor, useRange } from '../../app/AppContexts';
import { useDerived, useLedger, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Badge, Button, Card, EmptyState, IconButton, Input, PageHeader, cx } from '../../components/ui';
import type { Transaction } from '../../types/schemas';
import { RANGE_LABELS, addDays, dayKey } from '../../lib/dates';
import { refundCategory } from '../../domain/analytics';
import { findDuplicateGroups } from '../../domain/duplicates';
import { transactionsToCsv } from '../../lib/csv';
import { downloadText } from '../../lib/download';
import { TYPE_LABELS } from './TransactionEditor';
import { TxAmount, TxListItem, TypeIcon, txTitle } from './TxBits';
import { DeleteTransactionsDialog } from './DeleteTransactions';
import { TransactionDetail } from './TransactionDetail';
import { BulkCategorise } from './BulkCategorise';
import { TemplateManager } from './TemplateManager';
import { ActiveFilters, FilterPanel } from './FilterPanel';
import { duplicateDraft } from './drafts';
import { dayTotals, filterTransactions, readFilters, type CurrencyTotal, type ListParam } from './filters';

type SortKey = 'date' | 'amount' | 'title' | 'category' | 'account';
type Sort = { key: SortKey; dir: 'asc' | 'desc' };
const PAGE_SIZE = 50;
const URL_FILTERS = ['type', 'category', 'account', 'tag', 'currency', 'from', 'to', 'counted'] as const;
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });

export default function TransactionsPage() {
  const snap = useLedger();
  const settings = useSettings();
  const { accountsById, categoriesById } = useDerived();
  const { range, preset } = useRange();
  const editor = useEditor();
  const fmt = useFormat();
  const [params, setParams] = useSearchParams();
  const searchRef = useRef<HTMLInputElement>(null);

  const [local, setLocalState] = useState({ q: '', min: '', max: '' });
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<Sort>({ key: 'date', dir: 'desc' });
  const [paging, setPaging] = useState<{ key: string; page: number }>({ key: '', page: 0 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [detail, setDetail] = useState<Transaction | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Transaction[] | null>(null);
  const [bulkCat, setBulkCat] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);

  // The "/" shortcut navigates to ?focus=search; keep the filters that were applied.
  const lastSearch = useRef('');
  useEffect(() => {
    if (params.get('focus') === 'search') {
      searchRef.current?.focus();
      const next = new URLSearchParams(params);
      next.delete('focus');
      setParams(next.toString() ? next : new URLSearchParams(lastSearch.current), { replace: true });
    } else lastSearch.current = params.toString();
  }, [params, setParams]);

  const update = (change: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params);
    change(next);
    setParams(next, { replace: true });
  };

  // Picking a range in the header replaces a date filter that came from a link.
  const rangeKey = `${preset}|${range.fromKey}|${range.toKey}`;
  const lastRange = useRef(rangeKey);
  useEffect(() => {
    if (lastRange.current === rangeKey) return;
    lastRange.current = rangeKey;
    if (params.has('from') || params.has('to')) {
      const next = new URLSearchParams(params);
      next.delete('from');
      next.delete('to');
      setParams(next, { replace: true });
    }
  }, [rangeKey, params, setParams]);

  const filters = readFilters(params, local);
  const actions = {
    toggle: (param: ListParam, value: string) =>
      update((next) => {
        const values = (next.get(param) ?? '').split(',').filter(Boolean);
        const out = values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
        if (out.length) next.set(param, out.join(','));
        else next.delete(param);
      }),
    clearCounted: () => update((next) => next.delete('counted')),
    setDate: (param: 'from' | 'to', value: string) => update((next) => (value ? next.set(param, value) : next.delete(param))),
    setLocal: (patch: Partial<typeof local>) => setLocalState((s) => ({ ...s, ...patch })),
    clearAll: () => {
      setLocalState({ q: '', min: '', max: '' });
      update((next) => URL_FILTERS.forEach((k) => next.delete(k)));
    },
  };

  const dupIds = useMemo(() => new Set(findDuplicateGroups(snap.transactions).flat().map((t) => t.id)), [snap.transactions]);
  const byId = useMemo(() => new Map(snap.transactions.map((t) => [t.id, t])), [snap.transactions]);
  const currencyOf = (id: string) => accountsById.get(id)?.currency ?? settings.currency;

  const categoryOf = (t: Transaction) => (t.type === 'refund' ? refundCategory(t, byId) : t.categoryId);
  const key = (t: Transaction): string | number => {
    switch (sort.key) {
      case 'amount':
        return Math.abs(t.amountMinor);
      case 'title':
        return txTitle(t, accountsById).toLowerCase();
      case 'category':
        return categoriesById.get(categoryOf(t) ?? '')?.name ?? '';
      case 'account':
        return accountsById.get(t.accountId)?.name ?? '';
      default:
        return t.occurredAt;
    }
  };
  const dir = sort.dir === 'asc' ? 1 : -1;
  const filtered = filterTransactions(snap.transactions, filters, { range, timeZone: settings.timeZone, currencyOf, openingDateOf: (id) => accountsById.get(id)?.openingDate }).sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return (ka < kb ? -1 : ka > kb ? 1 : 0) * dir || (a.occurredAt < b.occurredAt ? 1 : -1);
  });

  // Any change to the filters or sort returns to the first page.
  const filterKey = JSON.stringify([filters, range.fromKey, range.toKey, sort]);
  const page = paging.key === filterKey ? paging.page : 0;
  const setPage = (n: number) => setPaging({ key: filterKey, page: n });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const visible = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const selectedTxs = filtered.filter((t) => selected.has(t.id));
  const activeFilters = filters.types.length + filters.categories.length + filters.accounts.length + filters.tags.length + filters.currencies.length + [filters.min, filters.max, filters.from, filters.to].filter(Boolean).length;

  // Day grouping only makes sense in date order. Totals cover every match, not just this page.
  const grouped = sort.key === 'date';
  const totals = dayTotals(filtered, settings.timeZone, currencyOf);
  const days: { key: string; txs: Transaction[] }[] = [];
  for (const t of visible) {
    const k = grouped ? dayKey(t.occurredAt, settings.timeZone) : 'all';
    if (days.at(-1)?.key === k) days.at(-1)!.txs.push(t);
    else days.push({ key: k, txs: [t] });
  }
  const today = fmt.today();
  const dayLabel = (k: string) =>
    k === today ? 'Today' : k === addDays(today, -1) ? 'Yesterday' : `${WEEKDAY.format(new Date(`${k}T00:00:00Z`))}, ${fmt.dayKey(k)}`;

  const toggleSort = (k: SortKey) => setSort((s) => (s.key === k ? { key: k, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: k === 'date' || k === 'amount' ? 'desc' : 'asc' }));
  const select = (ids: string[], on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      ids.forEach((id) => (on ? n.add(id) : n.delete(id)));
      return n;
    });
  const edit = (t: Transaction) => editor.open({ transaction: t });
  const duplicate = (t: Transaction) => editor.open({ draft: duplicateDraft(t) });

  // Row shortcuts apply only while something inside a row has focus.
  const onRowKey = (e: KeyboardEvent<HTMLTableRowElement>, t: Transaction) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'e' || k === 'd') {
      e.preventDefault();
      e.stopPropagation();
      (k === 'e' ? edit : duplicate)(t);
    } else if (k === 'arrowdown' || k === 'arrowup') {
      e.preventDefault();
      const rows = [...e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('[data-row-open]')];
      const here = rows.indexOf(e.currentTarget.querySelector<HTMLButtonElement>('[data-row-open]')!);
      rows[here + (k === 'arrowdown' ? 1 : -1)]?.focus();
    }
  };

  const description = filters.ids
    ? 'Showing transactions linked to an audit finding.'
    : `${filtered.length} in ${filters.from || filters.to ? 'the selected dates' : RANGE_LABELS[preset].toLowerCase()}`;

  return (
    <>
      <PageHeader
        title="Transactions"
        description={description}
        actions={
          <>
            <Button icon={<BookmarkPlus className="size-4" aria-hidden />} onClick={() => setShowTemplates(true)}>
              Templates
            </Button>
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
      {filters.ids && (
        <div className="mb-3 flex items-center gap-2 rounded-[10px] bg-wash px-3 py-2 text-sm">
          <span className="flex-1">
            Filtered to {filters.ids.length} related transaction{filters.ids.length === 1 ? '' : 's'}.
          </span>
          <Button size="sm" onClick={() => update((next) => next.delete('ids'))}>
            Show all
          </Button>
        </div>
      )}
      <div className="mb-3 flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input ref={searchRef} type="search" aria-label="Search merchant, description or notes" placeholder="Search transactions" className="!pl-9" value={local.q} onChange={(e) => actions.setLocal({ q: e.target.value })} />
        </div>
        <Button icon={<SlidersHorizontal className="size-4" aria-hidden />} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters} aria-controls="tx-filters">
          Filters{activeFilters ? ` (${activeFilters})` : ''}
        </Button>
        {visible.length > 0 && (
          <Button
            className="md:!hidden"
            aria-pressed={selectMode}
            onClick={() => {
              setSelectMode((m) => !m);
              setSelected(new Set());
            }}
          >
            {selectMode ? 'Done' : 'Select'}
          </Button>
        )}
      </div>
      {showFilters && <FilterPanel filters={filters} actions={actions} />}
      <ActiveFilters filters={filters} actions={actions} />

      {selectedTxs.length > 0 && (
        <div className="card sticky top-14 z-20 mb-3 flex flex-wrap items-center gap-2 !border-orange px-3 py-2 text-sm">
          <span className="flex-1 font-medium">{selectedTxs.length} selected</span>
          <Button size="sm" icon={<Tags className="size-3.5" />} onClick={() => setBulkCat(true)}>Categorise</Button>
          <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirmDelete(selectedTxs)}>Delete</Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
        </div>
      )}

      <Card bodyClassName="!p-0">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Search className="size-7" />}
            title={snap.transactions.length ? 'No transactions match' : 'No transactions yet'}
            action={
              !snap.transactions.length ? (
                <Button variant="primary" onClick={() => editor.open()}>Add your first transaction</Button>
              ) : activeFilters || local.q ? (
                <Button onClick={actions.clearAll}>Clear filters</Button>
              ) : undefined
            }
          >
            {snap.transactions.length ? 'Try a different search, filter or date range.' : 'Record income, expenses and transfers as they happen.'}
          </EmptyState>
        ) : (
          <>
            <div className="p-2 md:hidden">
              {days.map((day) => (
                <section key={day.key} aria-label={grouped ? dayLabel(day.key) : 'Transactions'}>
                  {grouped && (
                    <h2 className="flex items-baseline justify-between gap-3 px-2 pb-1 pt-3 text-xs font-semibold text-muted">
                      {dayLabel(day.key)}
                      <DayNet totals={totals.get(day.key)} />
                    </h2>
                  )}
                  <ul>
                    {day.txs.map((t) => (
                      <TxListItem
                        key={t.id}
                        tx={{ ...t, categoryId: categoryOf(t) }}
                        accounts={accountsById}
                        categories={categoriesById}
                        hideDate={grouped}
                        onClick={() => (selectMode ? select([t.id], !selected.has(t.id)) : setDetail(t))}
                        leading={
                          selectMode && (
                            <input type="checkbox" aria-label={`Select ${txTitle(t, accountsById)}`} className="mx-1 size-5 shrink-0 accent-[var(--orange)]" checked={selected.has(t.id)} onChange={(e) => select([t.id], e.target.checked)} />
                          )
                        }
                        trailing={
                          !selectMode && (
                            <IconButton label={`Duplicate ${txTitle(t, accountsById)}`} className="shrink-0 !p-2 text-muted" onClick={() => duplicate(t)}>
                              <Copy className="size-4" />
                            </IconButton>
                          )
                        }
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="table">
                <thead>
                  <tr>
                    <th className="w-8">
                      <input
                        type="checkbox"
                        aria-label="Select all on this page"
                        className="size-4 accent-[var(--orange)]"
                        checked={visible.length > 0 && visible.every((t) => selected.has(t.id))}
                        onChange={(e) => select(visible.map((t) => t.id), e.target.checked)}
                      />
                    </th>
                    <SortHeader sort={sort} onSort={toggleSort} k="date">Date</SortHeader>
                    <SortHeader sort={sort} onSort={toggleSort} k="title">Merchant / details</SortHeader>
                    <SortHeader sort={sort} onSort={toggleSort} k="category">Category</SortHeader>
                    <SortHeader sort={sort} onSort={toggleSort} k="account" className="hidden lg:table-cell">Account</SortHeader>
                    <SortHeader sort={sort} onSort={toggleSort} k="amount" className="!text-right">Amount</SortHeader>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {days.flatMap((day) =>
                    day.txs.map((t, i) => {
                      const catId = categoryOf(t);
                      const cat = catId ? categoriesById.get(catId) : undefined;
                      const title = txTitle(t, accountsById);
                      const first = grouped && i === 0;
                      return (
                        <tr key={t.id} className={cx('group cursor-pointer', first && '[&>td]:border-t [&>td]:border-t-rule-strong', selected.has(t.id) && 'bg-wash')} onClick={() => setDetail(t)} onKeyDown={(e) => onRowKey(e, t)}>
                          <td onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" aria-label={`Select ${title}`} className="size-4 accent-[var(--orange)]" checked={selected.has(t.id)} onChange={(e) => select([t.id], e.target.checked)} />
                          </td>
                          <td className="whitespace-nowrap">
                            {grouped ? (
                              <>
                                {first ? <span className="block font-semibold">{dayLabel(day.key)}</span> : <span className="sr-only">{dayLabel(day.key)}</span>}
                                {first && (
                                  <span className="block text-xs">
                                    <DayNet totals={totals.get(day.key)} />
                                  </span>
                                )}
                                <span className="block text-xs text-muted">{fmt.time(t.occurredAt)}</span>
                              </>
                            ) : (
                              <>
                                {fmt.date(t.occurredAt)}
                                <span className="block text-xs text-muted">{fmt.time(t.occurredAt)}</span>
                              </>
                            )}
                          </td>
                          <td className="w-full max-w-0">
                            <div className="flex items-center gap-2.5">
                              <TypeIcon type={t.type} />
                              <div className="min-w-0">
                                <button type="button" data-row-open className="block max-w-full truncate rounded-sm text-left font-medium" aria-keyshortcuts="E D">
                                  {title}
                                </button>
                                <p className="flex flex-wrap items-center gap-1 text-xs text-muted">
                                  {t.type !== 'expense' && t.type !== 'income' && <span>{TYPE_LABELS[t.type]}</span>}
                                  {t.description && t.merchant && <span className="truncate">{t.description}</span>}
                                  {t.tags.slice(0, 3).map((tag) => <span key={tag} className="chip !py-0 !text-[0.6875rem]">#{tag}</span>)}
                                  {dupIds.has(t.id) && <Badge tone="warn"><TriangleAlert className="size-3" /> Possible duplicate</Badge>}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap">{t.type === 'transfer' || t.type === 'adjustment' ? <span className="text-muted">—</span> : cat ? cat.name : <span className="text-muted">Uncategorised</span>}</td>
                          <td className="hidden whitespace-nowrap text-muted lg:table-cell">{accountsById.get(t.accountId)?.name ?? 'Unknown'}</td>
                          <td className="num"><TxAmount tx={t} account={accountsById.get(t.accountId)} /></td>
                          <td className="!px-1" onClick={(e) => e.stopPropagation()}>
                            <div className="flex justify-end opacity-60 group-focus-within:opacity-100 group-hover:opacity-100">
                              <IconButton label={`Edit ${title}`} onClick={() => edit(t)}>
                                <Pencil className="size-4" />
                              </IconButton>
                              <IconButton label={`Duplicate ${title}`} onClick={() => duplicate(t)}>
                                <Copy className="size-4" />
                              </IconButton>
                            </div>
                          </td>
                        </tr>
                      );
                    }),
                  )}
                </tbody>
              </table>
            </div>
            {pages > 1 && (
              <nav className="flex items-center justify-between border-t border-rule px-3 py-2 text-sm" aria-label="Pagination">
                <span className="text-muted">
                  {current * PAGE_SIZE + 1}–{Math.min(filtered.length, (current + 1) * PAGE_SIZE)} of {filtered.length}
                </span>
                <div className="flex gap-1">
                  <Button size="sm" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
                  <Button size="sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</Button>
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
          onEdit={(t) => { setDetail(null); edit(t); }}
          onDelete={(t) => setConfirmDelete([t])}
          onDuplicate={(t) => { setDetail(null); duplicate(t); }}
          onRefund={(t) => { setDetail(null); editor.open({ draft: { type: 'refund', accountId: t.accountId, refundOf: t.id, merchant: t.merchant, amountMinor: t.amountMinor } }); }}
        />
      )}

      <DeleteTransactionsDialog
        transactions={confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onDeleted={() => {
          setSelected(new Set());
          setDetail(null);
        }}
      />

      <BulkCategorise open={bulkCat} onClose={() => setBulkCat(false)} txs={selectedTxs} onDone={() => setSelected(new Set())} />
      <TemplateManager open={showTemplates} onClose={() => setShowTemplates(false)} />
    </>
  );
}

function DayNet({ totals }: { totals?: CurrencyTotal[] }) {
  const fmt = useFormat();
  if (!totals) return null;
  return (
    <span className="tnum whitespace-nowrap font-medium">
      <span className="sr-only">Day total </span>
      {totals.map((t) => `${t.netMinor > 0 ? '+' : t.netMinor < 0 ? '−' : ''}${fmt.money(Math.abs(t.netMinor), t.currency)}`).join(' · ')}
    </span>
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
      <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => onSort(k)}>
        {children}
        {sort.key === k && (sort.dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
      </button>
    </th>
  );
}
