import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, CalendarClock, Check, Pause, Pencil, Play, Plus, SkipForward, Trash2 } from 'lucide-react';
import { useEditor } from '../../app/AppContexts';
import { useDerived, useLedger, useService, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { useToast } from '../../components/Toast';
import { ConfirmDialog, Modal } from '../../components/Modal';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, IconButton, Input, PageHeader, Select, Stat, Textarea, cx } from '../../components/ui';
import { annualEquivalent, monthlyEquivalent, nextDue, recurringTotals, upcomingOccurrences, type Occurrence } from '../../domain/recurring';
import { FREQUENCIES, type Frequency, type Recurring } from '../../types/schemas';
import { minorToDecimalString, parseMoney } from '../../lib/money';
import { addDays, diffDays, fromLocalInputValue } from '../../lib/dates';

const FREQ_LABELS: Record<Frequency, string> = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', annually: 'Annually', custom: 'Custom interval' };

const TIMELINE_DAYS = 30;

export default function RecurringPage() {
  const snap = useLedger();
  const fmt = useFormat();
  const { accountsById } = useDerived();
  const [editing, setEditing] = useState<Recurring | 'new' | null>(null);
  // Undo actions outlive their row, so they read the latest records from here.
  const latest = useRef(snap.recurring);
  useEffect(() => {
    latest.current = snap.recurring;
  }, [snap.recurring]);
  const today = fmt.today();
  const due = useMemo(
    () => upcomingOccurrences(snap.recurring, snap.transactions, today, fmt.timeZone, 0).filter((o) => o.state === 'due' || o.state === 'overdue'),
    [snap.recurring, snap.transactions, today, fmt.timeZone],
  );
  const upcoming = useMemo(
    () => upcomingOccurrences(snap.recurring, snap.transactions, today, fmt.timeZone, TIMELINE_DAYS).filter((o) => o.state === 'upcoming'),
    [snap.recurring, snap.transactions, today, fmt.timeZone],
  );
  const totals = recurringTotals(snap.recurring, (id) => accountsById.get(id)?.currency, fmt.currency);
  const sorted = [...snap.recurring].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));

  return (
    <>
      <PageHeader
        title="Recurring"
        description="Subscriptions, bills and regular income. Nothing is recorded automatically: you confirm each occurrence."
        actions={<Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>New recurring</Button>}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Stat label="Monthly commitments" value={fmt.money(totals.monthlyExpense)} sub="Estimated, active expenses" />
        <Stat label="Annual commitments" value={fmt.money(totals.annualExpense)} sub="Estimated, active expenses" />
        <Stat label="Monthly recurring income" value={fmt.money(totals.monthlyIncome)} sub={`Only ${fmt.currency} accounts are included`} />
      </div>

      {due.length > 0 && (
        <Card title={`Needs confirmation (${due.length})`} id="rec-due" className="mb-4" bodyClassName="!p-0">
          <ul className="divide-y divide-rule">
            {due.map((o) => <DueRow key={`${o.recurring.id}-${o.date}`} o={o} latest={latest} />)}
          </ul>
        </Card>
      )}

      {sorted.length > 0 && <Timeline items={upcoming} today={today} />}

      {sorted.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarClock className="size-8 text-muted" />}
            title="No recurring items yet"
            action={<Button variant="primary" onClick={() => setEditing('new')}>Add a subscription or bill</Button>}
          >
            Track things like Spotify, rent, a phone plan or a regular allowance and get in-app reminders.
          </EmptyState>
        </Card>
      ) : (
        <Card title="All recurring items" id="rec-all" bodyClassName="!p-0">
          <ul className="divide-y divide-rule">
            {sorted.map((r) => <RecurringRow key={r.id} rec={r} onEdit={() => setEditing(r)} />)}
          </ul>
        </Card>
      )}
      {editing && <RecurringForm rec={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function confirmDraft(o: Occurrence, timeZone: string) {
  const r = o.recurring;
  return {
    type: r.kind,
    amountMinor: r.amountMinor,
    accountId: r.accountId,
    categoryId: r.categoryId,
    merchant: r.merchant,
    description: r.name,
    recurringId: r.id,
    recurringDate: o.date,
    occurredAt: fromLocalInputValue(`${o.date}T12:00`, timeZone) ?? undefined,
  };
}

function DueRow({ o, latest }: { o: Occurrence; latest: RefObject<Recurring[]> }) {
  const service = useService();
  const editor = useEditor();
  const toast = useToast();
  const fmt = useFormat();
  const { accountsById } = useDerived();
  const [busy, setBusy] = useState<'confirm' | 'skip' | null>(null);
  const r = o.recurring;
  const acct = accountsById.get(r.accountId);
  const fail = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not update');

  /** Records the scheduled amount as is; "Record" opens the editor to change it first. */
  const confirm = async () => {
    const draft = confirmDraft(o, fmt.timeZone);
    if (!draft.occurredAt) return;
    setBusy('confirm');
    try {
      const tx = await service.createTransaction({ ...draft, occurredAt: draft.occurredAt });
      toast.success(`Recorded ${r.name}`, { label: 'Undo', run: () => void service.deleteTransactions([tx]).catch(fail) });
    } catch (e) {
      // Stays busy on success: the row unmounts, and a second tap must not record twice.
      fail(e);
      setBusy(null);
    }
  };

  const skip = async () => {
    setBusy('skip');
    try {
      await service.skipOccurrence(r, o.date);
      const undo = () => {
        const current = latest.current.find((x) => x.id === r.id);
        if (current) void service.skipOccurrence(current, o.date, false).catch(fail);
      };
      toast.success('Skipped this occurrence', { label: 'Undo', run: undo });
    } catch (e) {
      // Stays busy on success: the row unmounts, and a second tap must not record twice.
      fail(e);
      setBusy(null);
    }
  };

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <BellRing className={cx('size-4', o.state === 'overdue' ? 'text-warn' : 'text-blue')} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{r.name}</p>
        <p className="text-xs text-muted">
          {o.state === 'overdue' ? 'Expected' : 'Due today'} {fmt.dayKey(o.date)} · {acct?.name ?? 'Unknown account'}
        </p>
      </div>
      <span className="tnum font-medium">{fmt.money(r.amountMinor, acct?.currency)}</span>
      <div className="flex w-full justify-end gap-2 sm:w-auto">
        <Button size="sm" variant="primary" icon={<Check className="size-3.5" aria-hidden />} loading={busy === 'confirm'} disabled={!!busy || !acct || acct.archived} onClick={() => void confirm()}>Confirm</Button>
        <Button size="sm" icon={<Pencil className="size-3.5" aria-hidden />} disabled={!!busy} onClick={() => editor.open({ draft: confirmDraft(o, fmt.timeZone) })}>Record</Button>
        <Button size="sm" variant="ghost" icon={<SkipForward className="size-3.5" aria-hidden />} loading={busy === 'skip'} disabled={!!busy} onClick={() => void skip()}>Skip</Button>
      </div>
    </li>
  );
}

function Timeline({ items, today }: { items: Occurrence[]; today: string }) {
  const fmt = useFormat();
  const { accountsById } = useDerived();
  const days = [...new Set(items.map((o) => o.date))];
  return (
    <Card title={`Next ${TIMELINE_DAYS} days`} id="rec-next" className="mb-4">
      {days.length === 0 ? (
        <p className="text-sm text-muted">Nothing scheduled in the next {TIMELINE_DAYS} days.</p>
      ) : (
        <ol className="ml-1.5 border-l border-rule-strong">
          {days.map((date) => {
            const away = diffDays(today, date);
            return (
              <li key={date} className="relative pb-4 pl-5 last:pb-0">
                <span aria-hidden className="absolute -left-[5px] top-1.5 size-2.5 rounded-full border-2 border-orange bg-surface" />
                <p className="text-xs text-muted">
                  <span className="font-medium text-ink">{fmt.dayKey(date)}</span> · {away === 1 ? 'tomorrow' : `in ${away} days`}
                </p>
                <ul className="mt-1 space-y-1">
                  {items.filter((o) => o.date === date).map((o) => {
                    const acct = accountsById.get(o.recurring.accountId);
                    const income = o.recurring.kind === 'income';
                    return (
                      <li key={o.recurring.id} className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate">{o.recurring.name}</span>
                        <span className={cx('tnum shrink-0 font-medium', income && 'text-ok')}>
                          {income ? '+' : ''}
                          {fmt.money(o.recurring.amountMinor, acct?.currency)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

function RecurringRow({ rec, onEdit }: { rec: Recurring; onEdit: () => void }) {
  const snap = useLedger();
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const { accountsById, categoriesById } = useDerived();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const acct = accountsById.get(rec.accountId);
  const cat = rec.categoryId ? categoriesById.get(rec.categoryId) : undefined;
  const next = rec.active ? nextDue(rec, snap.transactions, fmt.today(), fmt.timeZone) : null;
  const ended = rec.endDate && rec.endDate < fmt.today();
  return (
    <li className={cx('flex flex-wrap items-center gap-3 px-4 py-3', !rec.active && 'bg-surface-2')}>
      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          {rec.name}
          {rec.kind === 'income' && <Badge tone="ok">Income</Badge>}
          {!rec.active && <Badge>Paused</Badge>}
          {ended && <Badge>Ended</Badge>}
        </p>
        <p className="text-xs text-muted">
          {rec.frequency === 'custom' ? `Every ${rec.intervalDays} days` : FREQ_LABELS[rec.frequency]} · {acct?.name ?? 'Unknown account'}
          {cat ? ` · ${cat.name}` : ''}
          {next ? ` · next ${fmt.dayKey(next.date)}${next.state === 'overdue' ? ' (unconfirmed)' : ''}` : ''}
        </p>
      </div>
      <div className="mr-auto sm:mr-0 sm:text-right">
        <p className="tnum font-medium">{fmt.money(rec.amountMinor, acct?.currency)}</p>
        <p className="tnum text-xs text-muted">
          ≈ {fmt.money(monthlyEquivalent(rec), acct?.currency)}/mo · {fmt.money(annualEquivalent(rec), acct?.currency)}/yr
        </p>
      </div>
      <div className="flex gap-1">
        <IconButton label="Edit" onClick={onEdit}><Pencil className="size-4" /></IconButton>
        <IconButton
          label={rec.active ? 'Pause' : 'Resume'}
          onClick={() =>
            void service
              .saveRecurring({ ...stripMeta(rec), active: !rec.active }, rec)
              .then(() => toast.success(rec.active ? 'Paused' : 'Resumed'))
              .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not update'))
          }
        >
          {rec.active ? <Pause className="size-4" /> : <Play className="size-4" />}
        </IconButton>
        <IconButton label="Delete" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4" /></IconButton>
      </div>
      <ConfirmDialog
        open={confirmDelete}
        title="Delete recurring item?"
        danger
        confirmLabel="Delete"
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await service.deleteRecurring(rec);
          toast.success('Recurring item deleted');
        }}
      >
        “{rec.name}” will stop producing reminders. Transactions you already recorded are kept.
      </ConfirmDialog>
    </li>
  );
}

function stripMeta(r: Recurring) {
  const { id: _id, createdAt: _c, updatedAt: _u, rev: _r, ...rest } = r;
  return rest;
}

function RecurringForm({ rec, onClose }: { rec?: Recurring; onClose: () => void }) {
  const snap = useLedger();
  const settings = useSettings();
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const { activeAccounts, accountsById } = useDerived();
  const [name, setName] = useState(rec?.name ?? '');
  const [kind, setKind] = useState<Recurring['kind']>(rec?.kind ?? 'expense');
  const [accountId, setAccountId] = useState(rec?.accountId ?? settings.defaultAccountId ?? activeAccounts[0]?.id ?? '');
  const acct = accountsById.get(accountId);
  const [amount, setAmount] = useState(rec && acct ? minorToDecimalString(rec.amountMinor, acct.currency) : '');
  const [categoryId, setCategoryId] = useState(rec?.categoryId ?? '');
  const [merchant, setMerchant] = useState(rec?.merchant ?? '');
  const [frequency, setFrequency] = useState<Frequency>(rec?.frequency ?? 'monthly');
  const [intervalDays, setIntervalDays] = useState(String(rec?.intervalDays ?? 14));
  const [startDate, setStartDate] = useState(rec?.startDate ?? fmt.today());
  const [endDate, setEndDate] = useState(rec?.endDate ?? '');
  const [notes, setNotes] = useState(rec?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const cats = snap.categories.filter((c) => c.kind === kind && (!c.archived || c.id === rec?.categoryId));

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Give it a name, e.g. Spotify.';
    if (!acct) e.accountId = 'Choose an account.';
    const parsed = acct ? parseMoney(amount, acct.currency) : null;
    if (parsed && !parsed.ok) e.amount = parsed.error;
    else if (parsed?.ok && parsed.minor <= 0) e.amount = 'Enter an amount above zero.';
    const interval = Number(intervalDays);
    if (frequency === 'custom' && (!Number.isInteger(interval) || interval < 1 || interval > 3650)) e.intervalDays = 'Use a whole number of days (1–3650).';
    if (!startDate) e.startDate = 'Choose the first date.';
    if (endDate && startDate && endDate < startDate) e.endDate = 'The end date must be after the first date.';
    setErrors(e);
    if (Object.keys(e).length || !parsed?.ok) return;
    setBusy(true);
    try {
      await service.saveRecurring(
        {
          name: name.trim(),
          kind,
          amountMinor: parsed.minor,
          accountId,
          categoryId: categoryId || undefined,
          merchant: merchant.trim() || undefined,
          frequency,
          intervalDays: frequency === 'custom' ? interval : undefined,
          startDate,
          endDate: endDate || undefined,
          notes: notes.trim() || undefined,
          active: rec?.active ?? true,
          skippedDates: rec?.skippedDates ?? [],
        },
        rec,
      );
      toast.success(rec ? 'Recurring item updated' : 'Recurring item added');
      onClose();
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : 'Could not save.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={rec ? 'Edit recurring item' : 'New recurring item'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>{rec ? 'Save' : 'Add'}</Button>
        </>
      }
    >
      <form className="grid gap-3 sm:grid-cols-2" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <Field label="Name" htmlFor="r-name" error={errors.name}>
          <Input id="r-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Spotify Premium" />
        </Field>
        <Field label="Type" htmlFor="r-kind">
          <Select id="r-kind" value={kind} onChange={(e) => { setKind(e.target.value as Recurring['kind']); setCategoryId(''); }}>
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </Select>
        </Field>
        <Field label="Account" htmlFor="r-acct" error={errors.accountId}>
          <Select id="r-acct" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
          </Select>
        </Field>
        <Field label={`Amount${acct ? ` (${acct.currency})` : ''}`} htmlFor="r-amt" error={errors.amount}>
          <Input id="r-amt" inputMode="decimal" className="tnum" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
        </Field>
        <Field label="Category" htmlFor="r-cat">
          <Select id="r-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">None</option>
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Merchant (optional)" htmlFor="r-merchant" hint="Helps match the payments you record.">
          <Input id="r-merchant" value={merchant} maxLength={120} onChange={(e) => setMerchant(e.target.value)} />
        </Field>
        <Field label="Frequency" htmlFor="r-freq">
          <Select id="r-freq" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
            {FREQUENCIES.map((f) => <option key={f} value={f}>{FREQ_LABELS[f]}</option>)}
          </Select>
        </Field>
        {frequency === 'custom' ? (
          <Field label="Every (days)" htmlFor="r-int" error={errors.intervalDays}>
            <Input id="r-int" type="number" min={1} max={3650} value={intervalDays} onChange={(e) => setIntervalDays(e.target.value)} />
          </Field>
        ) : (
          <div className="hidden sm:block" />
        )}
        <Field label="First date" htmlFor="r-start" error={errors.startDate} hint="Later dates follow this one (month-end dates are kept at month end).">
          <Input id="r-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="End date (optional)" htmlFor="r-end" error={errors.endDate}>
          <Input id="r-end" type="date" value={endDate} min={startDate ? addDays(startDate, 1) : undefined} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="r-notes" className="sm:col-span-2">
          <Textarea id="r-notes" value={notes} maxLength={1000} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {errors.form && <div className="sm:col-span-2"><ErrorNote>{errors.form}</ErrorNote></div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
