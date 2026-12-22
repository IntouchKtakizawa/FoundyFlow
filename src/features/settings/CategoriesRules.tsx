import { useState } from 'react';
import { Archive, ArchiveRestore, Pencil, Plus, Trash2 } from 'lucide-react';
import { useDerived, useLedger, useService } from '../../app/StoreContext';
import { useToast } from '../../components/Toast';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { Badge, Button, Card, Checkbox, EmptyState, ErrorNote, Field, IconButton, Input, InfoNote, Select, cx } from '../../components/ui';
import { ICON_NAMES, Icon, Swatch } from '../../components/Icon';
import { matchRule } from '../../domain/categorize';
import type { Category, MerchantRule } from '../../types/schemas';

// ---------------------------------------------------------------- Categories
export function CategoriesPanel() {
  const snap = useLedger();
  const service = useService();
  const toast = useToast();
  const [editing, setEditing] = useState<Category | { kind: Category['kind'] } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const usage = new Map<string, number>();
  for (const t of snap.transactions) if (t.categoryId) usage.set(t.categoryId, (usage.get(t.categoryId) ?? 0) + 1);

  const list = (kind: Category['kind']) =>
    snap.categories.filter((c) => c.kind === kind && (showArchived || !c.archived)).sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Checkbox id="cat-arch" label="Show archived" checked={showArchived} onChange={setShowArchived} />
        <span className="flex-1" />
        <p className="text-xs text-muted">Edit a category to change its colour and icon. Archiving hides it from pickers; past transactions keep it.</p>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {(['expense', 'income'] as const).map((kind) => (
          <Card
            key={kind}
            title={kind === 'expense' ? 'Expense categories' : 'Income categories'}
            id={`cats-${kind}`}
            bodyClassName="!p-0"
            actions={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setEditing({ kind })}>Add</Button>}
          >
            <ul className="divide-y divide-rule">
              {list(kind).map((c) => (
                <li key={c.id} className={cx('flex min-h-12 items-center gap-3 px-4 py-2', c.archived && 'opacity-60')}>
                  <Swatch icon={c.icon} color={c.color} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm">{c.name}</span>
                  {c.archived && <Badge>Archived</Badge>}
                  <span className="tnum text-xs text-muted" title="Transactions using this category">
                    {usage.get(c.id) ?? 0}<span className="sr-only"> transactions</span>
                  </span>
                  <IconButton label={`Edit ${c.name}`} onClick={() => setEditing(c)}><Pencil className="size-4" /></IconButton>
                  <IconButton
                    label={c.archived ? `Restore ${c.name}` : `Archive ${c.name}`}
                    onClick={() => void service.setCategoryArchived(c, !c.archived).then(() => toast.success(c.archived ? 'Category restored' : 'Category archived'))}
                  >
                    {c.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
                  </IconButton>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      {editing && <CategoryForm initial={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

const SWATCHES = ['#c4502f', '#b25a00', '#8a6d1f', '#5f7a1f', '#2f7d5b', '#1f7a8c', '#2563a8', '#3339a9', '#6a4bb3', '#8e3b7c', '#a3324a', '#5c585b'];

function CategoryForm({ initial, onClose }: { initial: Category | { kind: Category['kind'] }; onClose: () => void }) {
  const snap = useLedger();
  const service = useService();
  const toast = useToast();
  const existing = 'id' in initial ? initial : undefined;
  const [name, setName] = useState(existing?.name ?? '');
  const [icon, setIcon] = useState(existing?.icon ?? 'tag');
  const [color, setColor] = useState(existing?.color ?? SWATCHES[0]!);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const n = name.trim();
    if (!n) return setError('Enter a name.');
    if (snap.categories.some((c) => c.kind === initial.kind && c.id !== existing?.id && c.name.toLowerCase() === n.toLowerCase()))
      return setError('A category with this name already exists.');
    setBusy(true);
    try {
      await service.saveCategory({ name: n, kind: initial.kind, icon, color }, existing);
      toast.success(existing ? 'Category updated' : 'Category added');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={existing ? 'Edit category' : `New ${initial.kind} category`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>Save</Button>
        </>
      }
    >
      <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="flex items-center gap-3 rounded-[var(--radius-brand)] bg-surface-2 p-3" aria-hidden>
          <Swatch icon={icon} color={color} />
          <span className="truncate text-sm font-medium">{name.trim() || 'New category'}</span>
        </div>
        <Field label="Name" htmlFor="c-name" error={error}>
          <Input id="c-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </Field>
        <fieldset>
          <legend className="mb-1 text-xs font-medium">Icon</legend>
          <div className="flex flex-wrap gap-1">
            {ICON_NAMES.map((n) => (
              <button
                key={n}
                type="button"
                aria-label={n.replace(/-/g, ' ')}
                aria-pressed={icon === n}
                onClick={() => setIcon(n)}
                className={cx('grid size-9 place-items-center rounded-[var(--radius-brand)] border transition-colors', icon === n ? 'border-orange bg-wash' : 'border-rule hover:bg-surface-2')}
              >
                <Icon name={n} />
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-xs font-medium">Colour</legend>
          <div className="flex flex-wrap items-center gap-1.5">
            {SWATCHES.map((s) => (
              <button
                key={s}
                type="button"
                aria-label={`Colour ${s}`}
                aria-pressed={color === s}
                onClick={() => setColor(s)}
                className={cx('size-8 rounded-full border-2 border-surface', color === s && 'ring-2 ring-ink')}
                style={{ background: s }}
              />
            ))}
            <input type="color" aria-label="Custom colour" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded-[var(--radius-brand)] border border-rule bg-transparent" />
          </div>
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// --------------------------------------------------------------------- Rules
export function RulesPanel() {
  const snap = useLedger();
  const service = useService();
  const toast = useToast();
  const { categoriesById } = useDerived();
  const [editing, setEditing] = useState<MerchantRule | 'new' | null>(null);
  const [deleting, setDeleting] = useState<MerchantRule | null>(null);
  const [probe, setProbe] = useState('');
  const rules = [...snap.rules].sort((a, b) => b.priority - a.priority || a.pattern.localeCompare(b.pattern));
  const hit = probe.trim() ? matchRule(probe, snap.rules, snap.categories) : null;

  return (
    <>
      <InfoNote>
        Rules suggest a category from the merchant name using simple text matching. They are not AI and never change transactions you already saved. The highest priority match wins; ties go to exact, then starts-with, then the longest pattern.
      </InfoNote>
      <div className="my-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card title="Merchant rules" id="rules-list" bodyClassName="!p-0" actions={<Button size="sm" icon={<Plus className="size-3.5" />} onClick={() => setEditing('new')}>Add rule</Button>}>
          {rules.length === 0 ? (
            <EmptyState title="No rules" />
          ) : (
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr><th>Merchant</th><th>Match</th><th>Category</th><th className="text-right">Priority</th><th><span className="sr-only">Actions</span></th></tr>
                </thead>
                <tbody>
                  {rules.map((r) => {
                    const cat = categoriesById.get(r.categoryId);
                    return (
                      <tr key={r.id} className={cx(!r.active && 'opacity-60')}>
                        <td className="font-medium">{r.pattern}{!r.active && <Badge className="ml-2">Off</Badge>}</td>
                        <td className="text-muted">{r.match === 'startsWith' ? 'starts with' : r.match}</td>
                        <td>{cat ? cat.name : <span className="text-bad">Missing category</span>}{cat?.archived && <span className="text-muted"> (archived)</span>}</td>
                        <td className="num">{r.priority}</td>
                        <td className="whitespace-nowrap text-right">
                          <IconButton label={`Edit rule ${r.pattern}`} onClick={() => setEditing(r)}><Pencil className="size-4" /></IconButton>
                          <IconButton label={`Delete rule ${r.pattern}`} onClick={() => setDeleting(r)}><Trash2 className="size-4" /></IconButton>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Test a merchant" id="rules-test">
          <Field label="Merchant name" htmlFor="probe">
            <Input id="probe" value={probe} onChange={(e) => setProbe(e.target.value)} placeholder="e.g. Sukiya Siam" />
          </Field>
          {probe.trim() && (
            <p className="mt-3 text-sm" role="status">
              {hit ? (
                <>Suggests <strong>{categoriesById.get(hit.categoryId)?.name}</strong> via rule “{hit.pattern}”.</>
              ) : (
                <span className="text-muted">No rule matches. The transaction would stay uncategorised until you choose one.</span>
              )}
            </p>
          )}
        </Card>
      </div>
      {editing && <RuleForm rule={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        title="Delete rule?"
        danger
        confirmLabel="Delete"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await service.deleteRule(deleting);
          toast.success('Rule deleted');
        }}
      >
        The rule “{deleting?.pattern}” will stop suggesting a category. Existing transactions are not changed.
      </ConfirmDialog>
    </>
  );
}

function RuleForm({ rule, onClose }: { rule?: MerchantRule; onClose: () => void }) {
  const snap = useLedger();
  const service = useService();
  const toast = useToast();
  const [pattern, setPattern] = useState(rule?.pattern ?? '');
  const [match, setMatch] = useState<MerchantRule['match']>(rule?.match ?? 'contains');
  const [categoryId, setCategoryId] = useState(rule?.categoryId ?? '');
  const [priority, setPriority] = useState(String(rule?.priority ?? 200));
  const [active, setActive] = useState(rule?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cats = snap.categories.filter((c) => !c.archived || c.id === rule?.categoryId);
  const submit = async () => {
    const p = pattern.trim();
    const prio = Number(priority);
    if (!p) return setError('Enter the merchant text to match.');
    if (!categoryId) return setError('Choose a category.');
    if (!Number.isInteger(prio) || prio < 0 || prio > 1000) return setError('Priority must be a whole number from 0 to 1000.');
    setBusy(true);
    try {
      await service.saveRule({ pattern: p, match, categoryId, priority: prio, active }, rule);
      toast.success(rule ? 'Rule updated' : 'Rule added');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={rule ? 'Edit rule' : 'New rule'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>Save</Button>
        </>
      }
    >
      <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Merchant text" htmlFor="r-pattern" hint="Matching ignores upper and lower case.">
          <Input id="r-pattern" value={pattern} maxLength={80} onChange={(e) => setPattern(e.target.value)} placeholder="e.g. Grab" />
        </Field>
        <Field label="Match" htmlFor="r-match">
          <Select id="r-match" value={match} onChange={(e) => setMatch(e.target.value as MerchantRule['match'])}>
            <option value="contains">Merchant contains the text</option>
            <option value="startsWith">Merchant starts with the text</option>
            <option value="exact">Merchant is exactly the text</option>
          </Select>
        </Field>
        <Field label="Category" htmlFor="r-cat">
          <Select id="r-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Choose…</option>
            <optgroup label="Expense">{cats.filter((c) => c.kind === 'expense').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
            <optgroup label="Income">{cats.filter((c) => c.kind === 'income').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
          </Select>
        </Field>
        <Field label="Priority" htmlFor="r-prio" hint="Higher wins. Built-in rules use 100; yours default to 200.">
          <Input id="r-prio" type="number" min={0} max={1000} value={priority} onChange={(e) => setPriority(e.target.value)} />
        </Field>
        <Checkbox id="r-active" label="Rule is on" checked={active} onChange={setActive} />
        {error && <ErrorNote>{error}</ErrorNote>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
