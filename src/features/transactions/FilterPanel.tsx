/** Advanced filters and the removable chips that summarise what is active. */
import { X } from 'lucide-react';
import { useDerived, useLedger } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Button, Field, Input } from '../../components/ui';
import { TRANSACTION_TYPES } from '../../types/schemas';
import { UNCATEGORISED, type Filters, type ListParam } from './filters';
import { chipClass } from './suggestions';
import { TYPE_LABELS } from './TransactionEditor';

interface Actions {
  toggle: (param: ListParam, value: string) => void;
  clearCounted: () => void;
  setDate: (param: 'from' | 'to', value: string) => void;
  setLocal: (patch: Partial<{ q: string; min: string; max: string }>) => void;
  clearAll: () => void;
}

function ToggleGroup({ label, options, selected, onToggle }: { label: string; options: { value: string; label: string }[]; selected: string[]; onToggle: (value: string) => void }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-medium">{label}</legend>
      <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto p-0.5">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={selected.includes(o.value)} className={chipClass(selected.includes(o.value))} onClick={() => onToggle(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function FilterPanel({ filters, actions }: { filters: Filters; actions: Actions }) {
  const snap = useLedger();
  const tags = [...new Set(snap.transactions.flatMap((t) => t.tags))].sort((a, b) => a.localeCompare(b));
  const currencies = [...new Set(snap.accounts.map((a) => a.currency))].sort();
  const categoryNames = snap.categories.map((c) => c.name);
  return (
    <section id="tx-filters" aria-label="Filters" className="card animate-enter mb-3 space-y-4 p-4">
      <ToggleGroup label="Type" selected={filters.types} onToggle={(v) => actions.toggle('type', v)} options={TRANSACTION_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))} />
      <ToggleGroup
        label="Categories"
        selected={filters.categories}
        onToggle={(v) => actions.toggle('category', v)}
        options={[
          { value: UNCATEGORISED, label: 'Uncategorised' },
          ...snap.categories
            .map((c) => ({ value: c.id, label: categoryNames.indexOf(c.name) !== categoryNames.lastIndexOf(c.name) ? `${c.name} (${c.kind})` : c.name }))
            .sort((a, b) => a.label.localeCompare(b.label)),
        ]}
      />
      <ToggleGroup label="Accounts" selected={filters.accounts} onToggle={(v) => actions.toggle('account', v)} options={snap.accounts.map((a) => ({ value: a.id, label: a.name }))} />
      {(currencies.length > 1 || filters.currencies.length > 0) && (
        <ToggleGroup label="Currency" selected={filters.currencies} onToggle={(v) => actions.toggle('currency', v)} options={currencies.map((c) => ({ value: c, label: c }))} />
      )}
      {tags.length > 0 && <ToggleGroup label="Tags" selected={filters.tags} onToggle={(v) => actions.toggle('tag', v)} options={tags.map((t) => ({ value: t, label: `#${t}` }))} />}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Field label="Min amount" htmlFor="f-min">
          <Input id="f-min" inputMode="decimal" value={filters.min} onChange={(e) => actions.setLocal({ min: e.target.value })} />
        </Field>
        <Field label="Max amount" htmlFor="f-max">
          <Input id="f-max" inputMode="decimal" value={filters.max} onChange={(e) => actions.setLocal({ max: e.target.value })} />
        </Field>
        <Field label="From date" htmlFor="f-from">
          <Input id="f-from" type="date" value={filters.from} onChange={(e) => actions.setDate('from', e.target.value)} />
        </Field>
        <Field label="To date" htmlFor="f-to">
          <Input id="f-to" type="date" value={filters.to} onChange={(e) => actions.setDate('to', e.target.value)} />
        </Field>
      </div>
    </section>
  );
}

export function ActiveFilters({ filters, actions }: { filters: Filters; actions: Actions }) {
  const snap = useLedger();
  const { accountsById, categoriesById } = useDerived();
  const fmt = useFormat();
  if (filters.ids) return null;
  const chips: { key: string; label: string; remove: () => void }[] = [
    ...(filters.q ? [{ key: 'q', label: `Search: ${filters.q}`, remove: () => actions.setLocal({ q: '' }) }] : []),
    ...filters.types.map((v) => ({ key: `type-${v}`, label: TYPE_LABELS[v as keyof typeof TYPE_LABELS] ?? v, remove: () => actions.toggle('type', v) })),
    ...filters.categories.map((v) => ({
      key: `cat-${v}`,
      label: v === UNCATEGORISED ? 'Uncategorised' : (categoriesById.get(v)?.name ?? 'Deleted category'),
      remove: () => actions.toggle('category', v),
    })),
    ...filters.accounts.map((v) => ({ key: `acct-${v}`, label: accountsById.get(v)?.name ?? (snap.ready ? 'Unknown account' : v), remove: () => actions.toggle('account', v) })),
    ...filters.currencies.map((v) => ({ key: `cur-${v}`, label: v, remove: () => actions.toggle('currency', v) })),
    ...filters.tags.map((v) => ({ key: `tag-${v}`, label: `#${v}`, remove: () => actions.toggle('tag', v) })),
    ...(filters.min ? [{ key: 'min', label: `At least ${filters.min}`, remove: () => actions.setLocal({ min: '' }) }] : []),
    ...(filters.max ? [{ key: 'max', label: `At most ${filters.max}`, remove: () => actions.setLocal({ max: '' }) }] : []),
    ...(filters.from ? [{ key: 'from', label: `From ${fmt.dayKey(filters.from)}`, remove: () => actions.setDate('from', '') }] : []),
    ...(filters.to ? [{ key: 'to', label: `To ${fmt.dayKey(filters.to)}`, remove: () => actions.setDate('to', '') }] : []),
    ...(filters.counted ? [{ key: 'counted', label: 'Only what charts count', remove: () => actions.clearCounted() }] : []),
  ];
  if (!chips.length) return null;
  return (
    <ul aria-label="Active filters" className="mb-3 flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <li key={c.key}>
          <button type="button" className={chipClass(true)} onClick={c.remove} aria-label={`Remove filter ${c.label}`}>
            {c.label}
            <X className="size-3" aria-hidden />
          </button>
        </li>
      ))}
      <li>
        <Button size="sm" variant="ghost" onClick={actions.clearAll}>
          Clear all
        </Button>
      </li>
    </ul>
  );
}
