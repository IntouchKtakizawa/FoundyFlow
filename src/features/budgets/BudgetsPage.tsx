import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Archive, ArchiveRestore, Pencil, PiggyBank, Plus, Trash2 } from 'lucide-react';
import { useDerived, useLedger, useService, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { useToast } from '../../components/Toast';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, IconButton, Input, PageHeader, Select, Tabs, cx } from '../../components/ui';
import { Swatch } from '../../components/Icon';
import { budgetHistory, budgetPace, budgetProgress, type BudgetProgress } from '../../domain/budgets';
import type { Budget } from '../../types/schemas';
import { minorToDecimalString, parseMoney } from '../../lib/money';
import { COMMON_CURRENCIES } from '../../domain/defaults';
import { GoalForm, GoalsSection } from './Goals';
import { Meter, Segmented } from './parts';

const STATE_COPY = { ok: 'On track', warning: 'Approaching limit', over: 'Over budget' } as const;

export default function BudgetsPage() {
  const [params, setParams] = useSearchParams();
  const section = params.get('tab') === 'goals' ? 'goals' : 'budgets';
  const [editing, setEditing] = useState<Budget | 'new' | null>(null);
  const [newGoal, setNewGoal] = useState(false);

  return (
    <>
      <PageHeader
        title="Budgets"
        description={
          section === 'budgets'
            ? 'Spending plans for a month or a custom period. Refunds reduce spending; transfers and adjustments are not counted.'
            : 'Track money you set aside. Goals never create transactions or change account balances.'
        }
        actions={
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={() => (section === 'budgets' ? setEditing('new') : setNewGoal(true))}>
            {section === 'budgets' ? 'New budget' : 'New goal'}
          </Button>
        }
      />
      <Tabs
        label="Planning"
        value={section}
        onChange={(v) => setParams(v === 'goals' ? { tab: 'goals' } : {}, { replace: true })}
        items={[{ value: 'budgets', label: 'Budgets' }, { value: 'goals', label: 'Savings goals' }]}
      />
      <div className="mt-4">
        {section === 'budgets' ? <BudgetList onNew={() => setEditing('new')} onEdit={setEditing} /> : <GoalsSection onNew={() => setNewGoal(true)} />}
      </div>
      {editing && <BudgetForm budget={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {newGoal && <GoalForm onClose={() => setNewGoal(false)} />}
    </>
  );
}

function BudgetList({ onNew, onEdit }: { onNew: () => void; onEdit: (b: Budget) => void }) {
  const snap = useLedger();
  const settings = useSettings();
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const now = useMemo(() => new Date(), []);
  const progress = useMemo(
    () =>
      snap.budgets
        .filter((b) => (tab === 'active' ? !b.archived : b.archived))
        .map((b) => budgetProgress(b, snap.transactions, snap.accounts, now, settings.timeZone)),
    [tab, snap.budgets, snap.transactions, snap.accounts, now, settings.timeZone],
  );

  return (
    <>
      {snap.budgets.some((b) => b.archived) || tab === 'archived' ? (
        <Segmented label="Budget lists" value={tab} onChange={setTab} items={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }]} />
      ) : null}
      {progress.length === 0 ? (
        <Card>
          <EmptyState
            icon={<PiggyBank className="size-8 text-muted" />}
            title={tab === 'active' ? 'No budgets yet' : 'No archived budgets'}
            action={tab === 'active' ? <Button variant="primary" onClick={onNew}>Create a budget</Button> : undefined}
          >
            {tab === 'active' && 'Set a monthly amount for everything, or for one category such as Food.'}
          </EmptyState>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {progress.map((p) => <BudgetCard key={p.budget.id} p={p} onEdit={() => onEdit(p.budget)} />)}
        </div>
      )}
    </>
  );
}

function BudgetCard({ p, onEdit }: { p: BudgetProgress; onEdit: () => void }) {
  const snap = useLedger();
  const settings = useSettings();
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const { categoriesById } = useDerived();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const b = p.budget;
  const cat = b.categoryId ? categoriesById.get(b.categoryId) : undefined;
  const history = useMemo(() => budgetHistory(b, snap.transactions, snap.accounts, new Date(), settings.timeZone, 6), [b, snap.transactions, snap.accounts, settings.timeZone]);
  const m = (v: number) => fmt.money(v, b.currency);
  const tone = p.state === 'over' ? 'bad' : p.state === 'warning' ? 'warn' : 'blue';
  const pace = budgetPace(p, fmt.today());
  const aheadBy = p.spentMinor - pace.expectedMinor;

  return (
    <div className="card animate-enter min-w-0 p-4">
      <div className="flex items-start gap-3">
        <Swatch icon={cat?.icon ?? 'wallet'} color={cat?.color ?? '#3339a9'} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold">{b.name}</h3>
          <p className="text-xs text-muted">
            {cat ? cat.name : 'All spending'} · {b.period === 'monthly' ? 'Monthly' : `${fmt.dayKey(p.period.fromKey)} – ${fmt.dayKey(p.period.toKey)}`} · {b.currency}
          </p>
        </div>
        <Badge tone={p.state === 'over' ? 'bad' : p.state === 'warning' ? 'warn' : 'ok'}>{STATE_COPY[p.state]}</Badge>
      </div>
      <div className="mt-4">
        <p className="mb-2 flex flex-wrap items-baseline gap-x-2">
          <span className={cx('tnum text-2xl font-semibold', p.remainingMinor < 0 && 'text-bad')}>{m(Math.abs(p.remainingMinor))}</span>
          <span className="text-sm text-muted">{p.remainingMinor >= 0 ? 'remaining' : 'beyond the plan'}</span>
        </p>
        <Meter value={p.percent} tone={tone} marker={pace.phase === 'active' ? pace.elapsedPercent : undefined} label={`${b.name}: ${p.percent}% used`} />
        <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-muted">
          <span><span className="tnum">{m(p.spentMinor)}</span> of <span className="tnum">{m(b.amountMinor)}</span> · {p.percent}% used</span>
          <span>alert at {b.warnAtPercent}%</span>
        </p>
        <p className="mt-2 text-xs">
          {pace.phase === 'upcoming' ? (
            <span className="text-muted">Starts {fmt.dayKey(p.period.fromKey)}</span>
          ) : pace.phase === 'ended' ? (
            <span className="text-muted">Ended {fmt.dayKey(p.period.toKey)}</span>
          ) : p.remainingMinor < 0 ? (
            <span className="text-muted">{pace.daysLeft} {pace.daysLeft === 1 ? 'day' : 'days'} left in this period</span>
          ) : (
            <>
              <span className={cx('font-medium', aheadBy > 0 ? 'text-warn' : 'text-ok')}>
                {aheadBy > 0 ? `${m(aheadBy)} ahead of pace` : 'On pace'}
              </span>
              <span className="text-muted"> · {m(pace.dailyMinor)} a day for {pace.daysLeft} {pace.daysLeft === 1 ? 'day' : 'days'}</span>
            </>
          )}
        </p>
      </div>
      {history.length > 0 && (
        <div className="mt-4">
          <p className="label mb-1.5">Previous months</p>
          <ul className="flex items-end gap-1.5" aria-label="Previous six months">
            {history.map((h) => (
              <li key={h.period.fromKey} className="flex flex-1 flex-col items-center gap-1" title={`${fmt.dayKey(h.period.fromKey)}: ${m(h.spentMinor)} (${h.percent}%)`}>
                <div className="flex h-12 w-full items-end rounded bg-surface-2">
                  <div
                    className={cx('w-full rounded', h.state === 'over' ? 'bg-bad' : h.state === 'warning' ? 'bg-warn' : 'bg-blue')}
                    style={{ height: `${Math.min(100, Math.max(2, h.percent))}%` }}
                  />
                </div>
                <span className="text-[10px] text-muted">{new Date(`${h.period.fromKey}T00:00:00Z`).toLocaleDateString(settings.locale, { month: 'short', timeZone: 'UTC' })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 flex justify-end gap-1">
        <IconButton label="Edit budget" onClick={onEdit}><Pencil className="size-4" /></IconButton>
        <IconButton
          label={b.archived ? 'Restore budget' : 'Archive budget'}
          onClick={() =>
            void service
              .setBudgetArchived(b, !b.archived)
              .then(() => toast.success(b.archived ? 'Budget restored' : 'Budget archived'))
              .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not update'))
          }
        >
          {b.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
        </IconButton>
        {b.archived && <IconButton label="Delete budget" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4" /></IconButton>}
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete budget?"
        danger
        confirmLabel="Delete"
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await service.deleteBudget(b);
          toast.success('Budget deleted');
        }}
      >
        “{b.name}” will be removed. Your transactions are not affected.
      </ConfirmDialog>
    </div>
  );
}

function BudgetForm({ budget, onClose }: { budget?: Budget; onClose: () => void }) {
  const snap = useLedger();
  const settings = useSettings();
  const service = useService();
  const toast = useToast();
  const [name, setName] = useState(budget?.name ?? '');
  const [categoryId, setCategoryId] = useState(budget?.categoryId ?? '');
  const [currency, setCurrency] = useState(budget?.currency ?? settings.currency);
  const [amount, setAmount] = useState(budget ? minorToDecimalString(budget.amountMinor, budget.currency) : '');
  const [period, setPeriod] = useState<Budget['period']>(budget?.period ?? 'monthly');
  const [startDate, setStartDate] = useState(budget?.startDate ?? '');
  const [endDate, setEndDate] = useState(budget?.endDate ?? '');
  const [warnAt, setWarnAt] = useState(String(budget?.warnAtPercent ?? 80));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const expenseCats = snap.categories.filter((c) => c.kind === 'expense' && (!c.archived || c.id === budget?.categoryId));
  const currencies = Array.from(new Set([settings.currency, ...snap.accounts.map((a) => a.currency), ...COMMON_CURRENCIES])).sort();

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Give the budget a name.';
    const parsed = parseMoney(amount, currency);
    if (!parsed.ok) e.amount = parsed.error;
    else if (parsed.minor <= 0) e.amount = 'Enter an amount above zero.';
    const warn = Number(warnAt);
    if (!Number.isInteger(warn) || warn < 1 || warn > 100) e.warnAt = 'Use a whole number from 1 to 100.';
    if (period === 'custom') {
      if (!startDate) e.startDate = 'Choose a start date.';
      if (!endDate) e.endDate = 'Choose an end date.';
      else if (startDate && endDate < startDate) e.endDate = 'The end date must be on or after the start date.';
    }
    setErrors(e);
    if (Object.keys(e).length || !parsed.ok) return;
    setBusy(true);
    try {
      await service.saveBudget(
        {
          name: name.trim(),
          categoryId: categoryId || undefined,
          currency,
          amountMinor: parsed.minor,
          period,
          startDate: period === 'custom' ? startDate : undefined,
          endDate: period === 'custom' ? endDate : undefined,
          warnAtPercent: warn,
          archived: budget?.archived,
        },
        budget,
      );
      toast.success(budget ? 'Budget updated' : 'Budget created');
      onClose();
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Could not save the budget.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={budget ? 'Edit budget' : 'New budget'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>{budget ? 'Save' : 'Create budget'}</Button>
        </>
      }
    >
      <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Name" htmlFor="b-name" error={errors.name} className="sm:col-span-2">
          <Input id="b-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Eating out" />
        </Field>
        <Field label="Category" htmlFor="b-cat" hint="Leave as All spending for an overall budget.">
          <Select id="b-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All spending</option>
            {expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Currency" htmlFor="b-cur" hint="Only transactions in this currency count.">
          <Select id="b-cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        <Field label="Amount" htmlFor="b-amt" error={errors.amount}>
          <Input id="b-amt" inputMode="decimal" className="tnum" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        <Field label="Alert when used (%)" htmlFor="b-warn" error={errors.warnAt}>
          <Input id="b-warn" type="number" min={1} max={100} value={warnAt} onChange={(e) => setWarnAt(e.target.value)} />
        </Field>
        <Field label="Period" htmlFor="b-period" className="sm:col-span-2">
          <Select id="b-period" value={period} onChange={(e) => setPeriod(e.target.value as Budget['period'])}>
            <option value="monthly">Every calendar month</option>
            <option value="custom">Custom dates</option>
          </Select>
        </Field>
        {period === 'custom' && (
          <>
            <Field label="Start date" htmlFor="b-start" error={errors.startDate}>
              <Input id="b-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </Field>
            <Field label="End date (inclusive)" htmlFor="b-end" error={errors.endDate}>
              <Input id="b-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
          </>
        )}
        {errors.form && <div className="sm:col-span-2"><ErrorNote>{errors.form}</ErrorNote></div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
