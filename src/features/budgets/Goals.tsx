/** Savings goals: money set aside, tracked separately from the ledger. */
import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Minus, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { useLedger, useService, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { useToast } from '../../components/Toast';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, IconButton, Input, Select, Textarea, cx } from '../../components/ui';
import { goalProgress, goalTotals } from '../../domain/goals';
import { COMMON_CURRENCIES } from '../../domain/defaults';
import type { Goal } from '../../types/schemas';
import { minorToDecimalString, parseMoney } from '../../lib/money';
import { Meter, Segmented } from './parts';

export function GoalsSection({ onNew }: { onNew: () => void }) {
  const snap = useLedger();
  const fmt = useFormat();
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  // Dialogs hold ids so they always act on the latest revision of a goal.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [money, setMoney] = useState<{ id: string; mode: 'add' | 'take' } | null>(null);
  const goals = snap.goals
    .filter((g) => (tab === 'active' ? !g.archived : g.archived))
    .sort((a, b) => (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') || a.name.localeCompare(b.name));
  const totals = useMemo(() => goalTotals(snap.goals), [snap.goals]);
  const editing = snap.goals.find((g) => g.id === editingId);
  const moving = snap.goals.find((g) => g.id === money?.id);

  return (
    <>
      {totals.size > 0 && (
        <div className="mb-4 flex flex-wrap gap-3">
          {[...totals].map(([cur, t]) => (
            <div key={cur} className="card px-4 py-3">
              <p className="label">Saved in {cur}</p>
              <p className="tnum text-xl font-semibold">{fmt.money(t.savedMinor, cur)}</p>
              <p className="tnum text-xs text-muted">of {fmt.money(t.targetMinor, cur)}</p>
            </div>
          ))}
        </div>
      )}
      {snap.goals.some((g) => g.archived) || tab === 'archived' ? (
        <Segmented label="Goal lists" value={tab} onChange={setTab} items={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }]} />
      ) : null}
      {goals.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target className="size-8 text-muted" />}
            title={tab === 'active' ? 'No savings goals yet' : 'No archived goals'}
            action={tab === 'active' ? <Button variant="primary" onClick={onNew}>Create a goal</Button> : undefined}
          >
            {tab === 'active' && 'Optional. Set a target such as an emergency fund or a trip, then note what you set aside.'}
          </EmptyState>
        </Card>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {goals.map((g) => (
            <li key={g.id} className="min-w-0">
              <GoalCard goal={g} onEdit={() => setEditingId(g.id)} onMoney={(mode) => setMoney({ id: g.id, mode })} />
            </li>
          ))}
        </ul>
      )}
      {editing && <GoalForm goal={editing} onClose={() => setEditingId(null)} />}
      {moving && money && <ContributeForm goal={moving} mode={money.mode} onClose={() => setMoney(null)} />}
    </>
  );
}

function GoalCard({ goal, onEdit, onMoney }: { goal: Goal; onEdit: () => void; onMoney: (mode: 'add' | 'take') => void }) {
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const p = goalProgress(goal, fmt.today());
  const m = (v: number) => fmt.money(v, goal.currency);

  const archive = async () => {
    setBusy(true);
    try {
      await service.saveGoal({ ...stripMeta(goal), archived: !goal.archived }, goal);
      toast.success(goal.archived ? 'Goal restored' : 'Goal archived');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update the goal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="card animate-enter flex h-full min-w-0 flex-col p-4" aria-label={goal.name}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{goal.name}</h3>
          <p className="text-xs text-muted">
            {goal.targetDate ? `By ${fmt.dayKey(goal.targetDate)}` : 'No target date'} · {goal.currency}
          </p>
        </div>
        {p.status === 'reached' ? <Badge tone="ok">Reached</Badge> : p.status === 'overdue' ? <Badge tone="warn">Date passed</Badge> : <Badge>{p.percent}%</Badge>}
      </div>
      <p className="mt-4 flex flex-wrap items-baseline gap-x-2">
        <span className="tnum text-2xl font-semibold">{m(goal.savedMinor)}</span>
        <span className="text-sm text-muted">of <span className="tnum">{m(goal.targetMinor)}</span></span>
      </p>
      <div className="mt-2">
        <Meter value={p.percent} tone={p.status === 'reached' ? 'ok' : 'orange'} label={`${goal.name}: ${p.percent}% saved`} />
      </div>
      <p className={cx('mt-2 text-xs', p.status === 'overdue' ? 'text-warn' : 'text-muted')}>
        {p.status === 'reached' && 'Target reached.'}
        {p.status === 'open' && `${m(p.remainingMinor)} to go.`}
        {p.status === 'overdue' && `${m(p.remainingMinor)} short of the target. Pick a new date to get a monthly amount.`}
        {p.status === 'dated' && p.monthlyMinor !== null && (
          <>
            <span className="tnum font-medium text-ink">{m(p.monthlyMinor)} a month</span> for {p.monthsLeft} {p.monthsLeft === 1 ? 'month' : 'months'} to get there.
          </>
        )}
      </p>
      {goal.notes && <p className="mt-2 whitespace-pre-wrap break-words text-xs text-muted">{goal.notes}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-1 pt-4">
        {!goal.archived && (
          <>
            <Button size="sm" variant="primary" icon={<Plus className="size-3.5" aria-hidden />} onClick={() => onMoney('add')}>Add money</Button>
            <Button size="sm" icon={<Minus className="size-3.5" aria-hidden />} disabled={goal.savedMinor === 0} onClick={() => onMoney('take')}>Withdraw</Button>
          </>
        )}
        <span className="flex-1" />
        <IconButton label={`Edit ${goal.name}`} onClick={onEdit}><Pencil className="size-4" /></IconButton>
        <IconButton label={`${goal.archived ? 'Restore' : 'Archive'} ${goal.name}`} disabled={busy} onClick={() => void archive()}>
          {goal.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
        </IconButton>
        <IconButton label={`Delete ${goal.name}`} onClick={() => setConfirmDelete(true)}><Trash2 className="size-4" /></IconButton>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete goal?"
        danger
        confirmLabel="Delete goal"
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await service.deleteGoal(goal);
          toast.success('Goal deleted');
        }}
      >
        “{goal.name}” and its saved amount will be removed. Balances and transactions are not affected.
      </ConfirmDialog>
    </article>
  );
}

function stripMeta(g: Goal) {
  const { id: _id, createdAt: _c, updatedAt: _u, rev: _r, ...rest } = g;
  return rest;
}

function ContributeForm({ goal, mode, onClose }: { goal: Goal; mode: 'add' | 'take'; onClose: () => void }) {
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const adding = mode === 'add';

  const submit = async () => {
    if (busy) return;
    const parsed = parseMoney(amount, goal.currency);
    const problem = !parsed.ok
      ? parsed.error
      : parsed.minor <= 0
        ? 'Enter an amount above zero.'
        : !adding && parsed.minor > goal.savedMinor
          ? `You can withdraw at most ${fmt.money(goal.savedMinor, goal.currency)}.`
          : null;
    setError(problem);
    setFormError(null);
    if (problem || !parsed.ok) return;
    setBusy(true);
    try {
      await service.contributeToGoal(goal, adding ? parsed.minor : -parsed.minor);
      toast.success(`${fmt.money(parsed.minor, goal.currency)} ${adding ? 'added to' : 'withdrawn from'} “${goal.name}”`);
      onClose();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : 'Could not update the goal.');
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      sheet
      size="sm"
      onClose={onClose}
      title={adding ? `Add money to ${goal.name}` : `Withdraw from ${goal.name}`}
      description={`${fmt.money(goal.savedMinor, goal.currency)} saved so far`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>{adding ? 'Add' : 'Withdraw'}</Button>
        </>
      }
    >
      <form className="grid gap-3" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label={`Amount (${goal.currency})`} htmlFor="g-amount" error={error} hint="This only updates the goal. No transaction is created and no balance changes.">
          <Input id="g-amount" inputMode="decimal" className="tnum" autoFocus autoComplete="off" value={amount} invalid={!!error} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        {formError && <ErrorNote>{formError}</ErrorNote>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function GoalForm({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const snap = useLedger();
  const settings = useSettings();
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  // Saving is checked against the goal as it was opened, so a change made elsewhere is not overwritten.
  const [original] = useState(goal);
  const [name, setName] = useState(goal?.name ?? '');
  const [currency, setCurrency] = useState(goal?.currency ?? settings.currency);
  const [target, setTarget] = useState(goal ? minorToDecimalString(goal.targetMinor, goal.currency) : '');
  const [saved, setSaved] = useState('');
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '');
  const [notes, setNotes] = useState(goal?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  // Changing currency would silently reinterpret money already saved.
  const locked = !!goal && goal.savedMinor > 0;
  const currencies = Array.from(new Set([currency, settings.currency, ...snap.accounts.map((a) => a.currency), ...COMMON_CURRENCIES])).sort();

  const submit = async () => {
    if (busy) return;
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Give the goal a name.';
    const parsedTarget = parseMoney(target, currency);
    if (!parsedTarget.ok) e.target = parsedTarget.error;
    else if (parsedTarget.minor <= 0) e.target = 'Enter an amount above zero.';
    const parsedSaved = goal ? null : parseMoney(saved || '0', currency);
    if (parsedSaved && !parsedSaved.ok) e.saved = parsedSaved.error;
    else if (parsedSaved?.ok && parsedSaved.minor < 0) e.saved = 'This cannot be negative.';
    if (targetDate && targetDate !== goal?.targetDate && targetDate < fmt.today()) e.date = 'Choose today or a later date.';
    setErrors(e);
    if (Object.keys(e).length || !parsedTarget.ok) return;
    setBusy(true);
    try {
      await service.saveGoal(
        {
          name: name.trim(),
          currency,
          targetMinor: parsedTarget.minor,
          savedMinor: original ? original.savedMinor : parsedSaved?.ok ? parsedSaved.minor : 0,
          targetDate: targetDate || undefined,
          notes: notes.trim() || undefined,
          archived: original?.archived ?? false,
        },
        original,
      );
      toast.success(goal ? 'Goal updated' : 'Goal created');
      onClose();
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Could not save the goal.' });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={goal ? 'Edit goal' : 'New goal'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>{goal ? 'Save' : 'Create goal'}</Button>
        </>
      }
    >
      <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Name" htmlFor="g-name" error={errors.name} className="sm:col-span-2">
          <Input id="g-name" value={name} maxLength={80} invalid={!!errors.name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emergency fund" />
        </Field>
        <Field label="Target amount" htmlFor="g-target" error={errors.target}>
          <Input id="g-target" inputMode="decimal" className="tnum" value={target} invalid={!!errors.target} onChange={(e) => setTarget(e.target.value)} placeholder="0.00" />
        </Field>
        <Field label="Currency" htmlFor="g-cur" hint={locked ? 'Withdraw the saved amount to change currency.' : undefined}>
          <Select id="g-cur" value={currency} disabled={locked} onChange={(e) => setCurrency(e.target.value)}>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        {!goal && (
          <Field label="Already saved (optional)" htmlFor="g-saved" error={errors.saved}>
            <Input id="g-saved" inputMode="decimal" className="tnum" value={saved} invalid={!!errors.saved} onChange={(e) => setSaved(e.target.value)} placeholder="0.00" />
          </Field>
        )}
        <Field label="Target date (optional)" htmlFor="g-date" error={errors.date} hint="Shows how much to set aside each month.">
          <Input id="g-date" type="date" value={targetDate} invalid={!!errors.date} onChange={(e) => setTargetDate(e.target.value)} />
        </Field>
        <Field label="Notes (optional)" htmlFor="g-notes" className="sm:col-span-2">
          <Textarea id="g-notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {errors.form && <div className="sm:col-span-2"><ErrorNote>{errors.form}</ErrorNote></div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
