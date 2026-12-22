/** Quick-add / edit transaction modal, available everywhere (button or N). */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { BookmarkPlus, TriangleAlert, Wand2 } from 'lucide-react';
import { useEditor } from '../../app/AppContexts';
import { useDerived, useLedger, useService, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { useToast } from '../../components/Toast';
import { Modal } from '../../components/Modal';
import { Button, ErrorNote, Field, Input, Select, Textarea, cx } from '../../components/ui';
import { TEMPLATE_TYPES, TRANSACTION_TYPES, type Template, type Transaction, type TransactionType } from '../../types/schemas';
import { templateDraft } from './drafts';
import { chipClass, frequentCategoryIds, recentMerchants, type RecentMerchant } from './suggestions';
import { matchRule } from '../../domain/categorize';
import { possibleDuplicatesOf } from '../../domain/duplicates';
import { minorToDecimalString, parseMoney } from '../../lib/money';
import { fromLocalInputValue, toLocalInputValue } from '../../lib/dates';
import { ConcurrentEditError } from '../../db/types';

export const TYPE_LABELS: Record<TransactionType, string> = {
  expense: 'Expense',
  income: 'Income',
  transfer: 'Transfer',
  refund: 'Refund',
  adjustment: 'Adjustment',
};

const TYPE_HINTS: Record<TransactionType, string> = {
  expense: 'Money you spent.',
  income: 'Money you received.',
  transfer: 'Money moved between your own accounts. Not counted as income or spending.',
  refund: 'Money returned for an earlier purchase. Reduces that category’s spending.',
  adjustment: 'A manual correction to the recorded balance. Excluded from income and spending analytics.',
};

interface FormState {
  type: TransactionType;
  amount: string;
  adjustDirection: 'increase' | 'decrease';
  accountId: string;
  toAccountId: string;
  toAmount: string;
  categoryId: string;
  merchant: string;
  description: string;
  occurredAt: string;
  notes: string;
  tags: string;
  refundOf: string;
}

function initialState(tx: Partial<Transaction> | undefined, defaults: { accountId: string; timeZone: string; currencyOf: (id: string) => string }): FormState {
  const type = tx?.type ?? 'expense';
  const accountId = tx?.accountId ?? defaults.accountId;
  const cur = defaults.currencyOf(accountId);
  return {
    type,
    amount: tx?.amountMinor !== undefined ? minorToDecimalString(Math.abs(tx.amountMinor), cur) : '',
    adjustDirection: (tx?.amountMinor ?? 0) < 0 ? 'decrease' : 'increase',
    accountId,
    toAccountId: tx?.toAccountId ?? '',
    toAmount: tx?.toAmountMinor !== undefined && tx.toAccountId ? minorToDecimalString(tx.toAmountMinor, defaults.currencyOf(tx.toAccountId)) : '',
    categoryId: tx?.categoryId ?? '',
    merchant: tx?.merchant ?? '',
    description: tx?.description ?? '',
    occurredAt: toLocalInputValue(tx?.occurredAt ?? new Date(), defaults.timeZone),
    notes: tx?.notes ?? '',
    tags: (tx?.tags ?? []).join(', '),
    refundOf: tx?.refundOf ?? '',
  };
}

export function TransactionEditor() {
  const { request, close } = useEditor();
  return request ? <EditorForm key={request.transaction?.id ?? 'new'} onClose={close} transaction={request.transaction} draft={request.draft} /> : null;
}

function EditorForm({ transaction, draft, onClose }: { transaction?: Transaction; draft?: Partial<Transaction>; onClose: () => void }) {
  const service = useService();
  const snap = useLedger();
  const settings = useSettings();
  const { activeAccounts, accountsById, categoriesById } = useDerived();
  const fmt = useFormat();
  const toast = useToast();
  const currencyOf = (id: string) => accountsById.get(id)?.currency ?? settings.currency;
  const fallbackAccount =
    (settings.defaultAccountId && accountsById.get(settings.defaultAccountId) && !accountsById.get(settings.defaultAccountId)!.archived
      ? settings.defaultAccountId
      : activeAccounts[0]?.id) ?? '';
  const [f, setF] = useState<FormState>(() => initialState(transaction ?? draft, { accountId: fallbackAccount, timeZone: settings.timeZone, currencyOf }));
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [categoryTouched, setCategoryTouched] = useState(!!(transaction?.categoryId ?? draft?.categoryId));
  const [accountTouched, setAccountTouched] = useState(!!draft?.accountId);
  // Category set by the last recent-merchant chip, so another chip can take it back.
  const chipCategory = useRef('');
  // Schedule link of the entry being confirmed; only the first save carries it.
  const [link, setLink] = useState({ recurringId: draft?.recurringId, recurringDate: draft?.recurringDate });
  const [status, setStatus] = useState('');
  const [templateName, setTemplateName] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const savingRef = useRef(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((s) => ({ ...s, [k]: v }));
    setConfirmDuplicate(false);
    setStatus('');
  };

  const chooseType = (t: TransactionType) => {
    // Categories belong to one kind; never carry an expense category over to income.
    if ((t === 'income') !== (f.type === 'income')) {
      set('categoryId', '');
      setCategoryTouched(false);
    }
    set('type', t);
  };
  const chooseCategory = (id: string) => {
    chipCategory.current = '';
    setCategoryTouched(true);
    set('categoryId', id);
  };

  useEffect(() => {
    setTimeout(() => {
      // Never pull focus out of a field the user has already moved to.
      if (!document.activeElement?.matches('input, select, textarea')) amountRef.current?.focus();
    }, 30);
  }, []);

  const currency = currencyOf(f.accountId);
  const toCurrency = f.toAccountId ? currencyOf(f.toAccountId) : currency;
  const crossCurrency = f.type === 'transfer' && !!f.toAccountId && toCurrency !== currency;
  const kind = f.type === 'income' ? 'income' : 'expense';
  const categories = snap.categories.filter((c) => c.kind === kind && (!c.archived || c.id === f.categoryId)).sort((a, b) => a.name.localeCompare(b.name));
  const accountOptions = snap.accounts.filter((a) => !a.archived || a.id === f.accountId || a.id === f.toAccountId);

  const history = useMemo(
    () => ({
      merchants: { expense: recentMerchants(snap.transactions, 'expense'), income: recentMerchants(snap.transactions, 'income') },
      categories: { expense: frequentCategoryIds(snap.transactions, 'expense'), income: frequentCategoryIds(snap.transactions, 'income') },
    }),
    [snap.transactions],
  );

  // Rule-based category suggestion while the user hasn't picked one manually.
  const ruleMatch = useMemo(() => (f.type === 'expense' || f.type === 'income' ? matchRule(f.merchant, snap.rules, snap.categories) : null), [f.merchant, f.type, snap.rules, snap.categories]);
  const suggested = ruleMatch && snap.categories.find((c) => c.id === ruleMatch.categoryId && c.kind === kind) ? ruleMatch : null;
  const categoryId = !categoryTouched && suggested ? suggested.categoryId : f.categoryId;

  const refundCandidates = useMemo(
    () =>
      f.type === 'refund'
        ? snap.transactions.filter((t) => t.type === 'expense' && t.accountId === f.accountId).slice(0, 60)
        : [],
    [f.type, f.accountId, snap.transactions],
  );

  const build = () => {
    const e: Partial<Record<keyof FormState, string>> = {};
    const amt = parseMoney(f.amount, currency);
    if (!amt.ok) e.amount = amt.error;
    else if (amt.minor === 0) e.amount = 'Amount must be greater than zero';
    if (!f.accountId) e.accountId = 'Choose an account';
    if (f.type === 'transfer') {
      if (!f.toAccountId) e.toAccountId = 'Choose where the money went';
      else if (f.toAccountId === f.accountId) e.toAccountId = 'Choose a different account';
    }
    let toAmountMinor: number | undefined;
    if (crossCurrency) {
      const ta = parseMoney(f.toAmount, toCurrency);
      if (!ta.ok) e.toAmount = `Enter the amount received in ${toCurrency}`;
      else toAmountMinor = ta.minor;
    }
    const occurredAt = fromLocalInputValue(f.occurredAt, settings.timeZone);
    if (!occurredAt) e.occurredAt = 'Choose a valid date and time';
    setErrors(e);
    if (Object.keys(e).length || !amt.ok || !occurredAt) return null;
    const signed = f.type === 'adjustment' && f.adjustDirection === 'decrease' ? -amt.minor : amt.minor;
    const usesCategory = f.type === 'expense' || f.type === 'income' || f.type === 'refund';
    return {
      type: f.type,
      amountMinor: signed,
      accountId: f.accountId,
      toAccountId: f.type === 'transfer' ? f.toAccountId : undefined,
      toAmountMinor: f.type === 'transfer' ? toAmountMinor : undefined,
      categoryId: usesCategory && categoryId ? categoryId : undefined,
      merchant: f.type === 'transfer' || f.type === 'adjustment' ? undefined : f.merchant.trim() || undefined,
      description: f.description.trim() || undefined,
      notes: f.notes.trim() || undefined,
      tags: [...new Set(f.tags.split(',').map((t) => t.trim()).filter(Boolean))].slice(0, 20),
      occurredAt,
      refundOf: f.type === 'refund' && f.refundOf ? f.refundOf : undefined,
      recurringId: transaction ? transaction.recurringId : link.recurringId,
      recurringDate: transaction ? transaction.recurringDate : link.recurringDate,
      importFingerprint: transaction?.importFingerprint,
    };
  };

  const fields = build;
  const draftForDup = (() => {
    const amt = parseMoney(f.amount, currency);
    const occurredAt = fromLocalInputValue(f.occurredAt, settings.timeZone);
    if (!amt.ok || !occurredAt || !f.accountId) return null;
    return {
      id: transaction?.id ?? '__new__',
      accountId: f.accountId,
      type: f.type,
      amountMinor: f.type === 'adjustment' && f.adjustDirection === 'decrease' ? -amt.minor : amt.minor,
      toAccountId: f.type === 'transfer' ? f.toAccountId || undefined : undefined,
      merchant: f.merchant || undefined,
      description: f.description || undefined,
      occurredAt,
    };
  })();
  const duplicates = draftForDup ? possibleDuplicatesOf(draftForDup, snap.transactions) : [];

  const save = async (addAnother: boolean) => {
    if (savingRef.current) return;
    const input = fields();
    if (!input) return;
    if (duplicates.length && !confirmDuplicate && !transaction) {
      setConfirmDuplicate(true);
      return;
    }
    savingRef.current = true;
    setBusy(true);
    setFormError(null);
    try {
      if (transaction) {
        await service.updateTransaction(transaction, input);
        toast.success('Transaction updated');
      } else {
        await service.createTransaction(input);
        toast.success(`${TYPE_LABELS[input.type]} recorded`);
      }
      if (addAnother) {
        setF((s) => ({ ...s, amount: '', toAmount: '', categoryId: '', merchant: '', description: '', notes: '', tags: '', refundOf: '' }));
        setLink({ recurringId: undefined, recurringDate: undefined });
        setStatus(`${TYPE_LABELS[input.type]} saved. Add the next one.`);
        setTemplateName(null);
        setCategoryTouched(false);
        setConfirmDuplicate(false);
        amountRef.current?.focus();
      } else onClose();
    } catch (e) {
      setFormError(e instanceof ConcurrentEditError ? e.message : e instanceof Error ? e.message : 'Could not save.');
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  const isNew = !transaction;
  const usesMerchant = f.type !== 'transfer' && f.type !== 'adjustment';
  const usesCategory = usesMerchant;
  const canTemplate = (TEMPLATE_TYPES as readonly string[]).includes(f.type);
  const recents = isNew && (f.type === 'expense' || f.type === 'income') ? history.merchants[f.type] : [];
  const topCategories = usesCategory
    ? history.categories[kind]
        .map((id) => categories.find((c) => c.id === id))
        .filter((c) => c !== undefined)
        .slice(0, 6)
    : [];

  const applyRecent = (r: RecentMerchant) => {
    set('merchant', r.merchant);
    const category = r.categoryId ? categoriesById.get(r.categoryId) : undefined;
    if (category && !category.archived && category.kind === kind) {
      chooseCategory(category.id);
      chipCategory.current = category.id;
    } else if (chipCategory.current && f.categoryId === chipCategory.current) {
      set('categoryId', '');
      setCategoryTouched(false);
    }
    const account = accountsById.get(r.accountId);
    // A typed amount must never change currency because of a chip.
    if (!accountTouched && account && !account.archived && (!f.amount.trim() || account.currency === currency)) set('accountId', account.id);
  };

  const applyTemplate = (t: Template) => {
    const d = templateDraft(t, accountsById, categoriesById);
    setF((s) => ({
      ...s,
      type: t.type,
      accountId: d.accountId ?? s.accountId,
      toAccountId: d.toAccountId ?? '',
      toAmount: '',
      amount: d.amountMinor !== undefined ? minorToDecimalString(d.amountMinor, currencyOf(d.accountId!)) : s.amount,
      categoryId: d.categoryId ?? '',
      merchant: d.merchant ?? '',
      notes: d.notes ?? '',
      refundOf: '',
    }));
    setCategoryTouched(!!d.categoryId);
    if (d.accountId) setAccountTouched(true);
    // A template is a different entry from the scheduled one being recorded.
    setLink({ recurringId: undefined, recurringDate: undefined });
    setConfirmDuplicate(false);
    setStatus(d.accountId ? `Applied “${t.name}”.` : `Applied “${t.name}”. Its account is no longer available, so check the account and amount.`);
    amountRef.current?.focus();
  };

  const saveAsTemplate = async () => {
    const name = templateName?.trim();
    if (!name) return setTemplateError('Name the template');
    const amt = f.amount.trim() ? parseMoney(f.amount, currency) : null;
    if (amt && !amt.ok) return setTemplateError(amt.error);
    if (!f.accountId) return setTemplateError('Choose an account');
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      await service.saveTemplate({
        name,
        type: f.type as Template['type'],
        amountMinor: amt?.ok && amt.minor > 0 ? amt.minor : undefined,
        accountId: f.accountId,
        toAccountId: f.type === 'transfer' ? f.toAccountId || undefined : undefined,
        categoryId: f.type === 'transfer' ? undefined : categoryId || undefined,
        merchant: f.type === 'transfer' ? undefined : f.merchant.trim() || undefined,
        notes: f.notes.trim() || undefined,
      });
      setTemplateName(null);
      setTemplateError(null);
      setStatus(`Template “${name}” saved.`);
    } catch (e) {
      setTemplateError(e instanceof Error ? e.message : 'Could not save the template.');
    } finally {
      savingRef.current = false;
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void save(e.shiftKey && isNew);
    }
  };

  if (!activeAccounts.length && !transaction) {
    return (
      <Modal open onClose={onClose} title="Add a transaction" size="sm">
        <p className="text-sm text-muted">Create an account first, then you can record transactions against it.</p>
        <div className="mt-4 flex justify-end">
          <a className="btn btn-primary" href="#/accounts?new=1" onClick={onClose}>
            Create an account
          </a>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open
      sheet
      onClose={onClose}
      title={transaction ? 'Edit transaction' : draft?.recurringId ? 'Confirm recurring payment' : 'Add a transaction'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {!transaction && (
            <Button onClick={() => void save(true)} disabled={busy} aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter">
              Save and add another
            </Button>
          )}
          <Button variant="primary" loading={busy} onClick={() => void save(false)} aria-keyshortcuts="Control+Enter Meta+Enter">
            {confirmDuplicate ? 'Save anyway' : transaction ? 'Save changes' : 'Save'}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        noValidate
        onKeyDown={onKeyDown}
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <div role="radiogroup" aria-label="Transaction type" className="grid grid-cols-3 gap-1 rounded-[12px] bg-surface-2 p-1 sm:grid-cols-5">
          {TRANSACTION_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={f.type === t}
              onClick={() => chooseType(t)}
              className={cx('rounded-[9px] px-2 py-1.5 text-sm transition-colors', f.type === t ? 'bg-surface font-semibold text-ink shadow-sm' : 'text-muted hover:text-ink')}
            >
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>
        <p className="!mt-1.5 text-xs text-muted">{TYPE_HINTS[f.type]}</p>

        {isNew && snap.templates.length > 0 && (
          <div role="group" aria-label="Templates" className="flex gap-1.5 overflow-x-auto py-0.5">
            {[...snap.templates]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((t) => (
                <button key={t.id} type="button" className={chipClass(false)} onClick={() => applyTemplate(t)}>
                  <BookmarkPlus className="size-3.5" aria-hidden />
                  {t.name}
                </button>
              ))}
          </div>
        )}
        <p role="status" className="text-xs font-medium text-ok empty:hidden">
          {status}
        </p>

        <Field label={`Amount (${currency})`} htmlFor="tx-amount" error={errors.amount}>
          <div className="flex gap-1.5">
            {f.type === 'adjustment' && (
              <Select aria-label="Direction" className="!w-auto" value={f.adjustDirection} onChange={(e) => set('adjustDirection', e.target.value as FormState['adjustDirection'])}>
                <option value="increase">+ Increase</option>
                <option value="decrease">− Decrease</option>
              </Select>
            )}
            <Input
              ref={amountRef}
              id="tx-amount"
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              placeholder="0.00"
              className="tnum !py-2.5 !text-3xl font-semibold"
              value={f.amount}
              invalid={!!errors.amount}
              onChange={(e) => set('amount', e.target.value)}
            />
          </div>
        </Field>

        {recents.length > 0 && (
          <div role="group" aria-label={f.type === 'income' ? 'Recent sources' : 'Recent merchants'} className="flex gap-1.5 overflow-x-auto py-0.5">
            {recents.map((r) => (
              <button key={r.merchant} type="button" aria-pressed={f.merchant === r.merchant} className={chipClass(f.merchant === r.merchant)} onClick={() => applyRecent(r)}>
                {r.merchant}
              </button>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={f.type === 'transfer' ? 'From account' : 'Account'} htmlFor="tx-account" error={errors.accountId}>
            <Select id="tx-account" value={f.accountId} onChange={(e) => {
              setAccountTouched(true);
              set('accountId', e.target.value);
            }} invalid={!!errors.accountId}>
              {!f.accountId && <option value="">Choose…</option>}
              {accountOptions.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.currency}){a.archived ? ' — archived' : ''}
                </option>
              ))}
            </Select>
          </Field>
          {f.type === 'transfer' ? (
            <Field label="To account" htmlFor="tx-to" error={errors.toAccountId}>
              <Select id="tx-to" value={f.toAccountId} onChange={(e) => set('toAccountId', e.target.value)} invalid={!!errors.toAccountId}>
                <option value="">Choose…</option>
                {accountOptions
                  .filter((a) => a.id !== f.accountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
              </Select>
            </Field>
          ) : f.type !== 'adjustment' ? (
            <Field label={f.type === 'income' ? 'Source' : 'Merchant'} htmlFor="tx-merchant">
              <Input id="tx-merchant" list="merchant-list" autoComplete="off" value={f.merchant} maxLength={120} placeholder={f.type === 'income' ? 'e.g. Family allowance' : 'e.g. Sukiya'} onChange={(e) => set('merchant', e.target.value)} />
            </Field>
          ) : null}
          {crossCurrency && (
            <Field label={`Amount received (${toCurrency})`} htmlFor="tx-toamount" error={errors.toAmount} hint="Required: currencies are never converted automatically.">
              <Input id="tx-toamount" inputMode="decimal" className="tnum" value={f.toAmount} invalid={!!errors.toAmount} onChange={(e) => set('toAmount', e.target.value)} />
            </Field>
          )}
          {(f.type === 'expense' || f.type === 'income' || f.type === 'refund') && (
            <Field
              label="Category"
              htmlFor="tx-category"
              hint={suggested && !categoryTouched ? (
                <span className="inline-flex items-center gap-1"><Wand2 className="size-3" aria-hidden /> Suggested by your rule “{suggested.pattern}”</span>
              ) : f.type === 'refund' ? 'Leave empty to use the original expense’s category.' : undefined}
            >
              <Select
                id="tx-category"
                value={categoryId}
                onChange={(e) => chooseCategory(e.target.value)}
              >
                <option value="">{f.type === 'refund' ? 'Same as original' : 'Uncategorised'}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {topCategories.length > 0 && (
            <div role="group" aria-label="Frequent categories" className="flex flex-wrap gap-1.5 sm:col-span-2">
              {topCategories.map((c) => (
                <button key={c.id} type="button" aria-pressed={categoryId === c.id} className={chipClass(categoryId === c.id)} onClick={() => chooseCategory(categoryId === c.id ? '' : c.id)}>
                  {c.name}
                </button>
              ))}
            </div>
          )}
          {f.type === 'refund' && (
            <Field label="Original expense (optional)" htmlFor="tx-refundof">
              <Select id="tx-refundof" value={f.refundOf} onChange={(e) => set('refundOf', e.target.value)}>
                <option value="">Not linked</option>
                {refundCandidates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {fmt.date(t.occurredAt)} · {t.merchant ?? t.description ?? 'Expense'} · {fmt.money(t.amountMinor, currencyOf(t.accountId))}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Date and time" htmlFor="tx-date" error={errors.occurredAt} hint={`Time zone: ${settings.timeZone}`}>
            <Input id="tx-date" type="datetime-local" value={f.occurredAt} invalid={!!errors.occurredAt} onChange={(e) => set('occurredAt', e.target.value)} />
          </Field>
          <Field label="Description" htmlFor="tx-desc" className="sm:col-span-2">
            <Input id="tx-desc" value={f.description} maxLength={240} autoComplete="off" onChange={(e) => set('description', e.target.value)} placeholder={f.type === 'adjustment' ? 'Why the balance needed correcting' : 'Optional'} />
          </Field>
          <Field label="Tags" htmlFor="tx-tags" hint="Separate with commas">
            <Input id="tx-tags" value={f.tags} autoComplete="off" onChange={(e) => set('tags', e.target.value)} placeholder="e.g. trip, work" />
          </Field>
          <Field label="Notes" htmlFor="tx-notes">
            <Textarea id="tx-notes" rows={2} value={f.notes} maxLength={2000} onChange={(e) => set('notes', e.target.value)} className="!min-h-[2.4rem]" />
          </Field>
        </div>
        <datalist id="merchant-list">
          {[...new Set(snap.transactions.slice(0, 400).map((t) => t.merchant).filter(Boolean) as string[])].slice(0, 80).map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        {duplicates.length > 0 && !transaction && (
          <div className="flex gap-2 rounded-[10px] bg-warn-wash px-3 py-2 text-sm text-warn" role="alert">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>
              This looks like {duplicates.length === 1 ? 'an entry' : `${duplicates.length} entries`} you already recorded ({duplicates.map((d) => fmt.dateTime(d.occurredAt)).join(', ')}).
              {confirmDuplicate ? ' Press “Save anyway” if it really is a separate transaction.' : ''}
            </span>
          </div>
        )}
        {canTemplate &&
          (templateName === null ? (
            <Button size="sm" variant="ghost" icon={<BookmarkPlus className="size-4" aria-hidden />} onClick={() => setTemplateName(f.merchant.trim())}>
              Save as template
            </Button>
          ) : (
            <div className="rounded-[10px] bg-surface-2 p-3">
              <Field label="Template name" htmlFor="tx-template-name" error={templateError} hint="Keeps type, amount, accounts, category, merchant and notes. Leave the amount empty if it varies.">
                <div className="flex flex-wrap gap-2">
                  <Input
                    id="tx-template-name"
                    className="min-w-0 flex-1"
                    autoFocus
                    maxLength={80}
                    value={templateName}
                    onChange={(e) => {
                      setTemplateName(e.target.value);
                      setTemplateError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        void saveAsTemplate();
                      }
                    }}
                  />
                  <Button onClick={() => void saveAsTemplate()}>Save template</Button>
                  <Button variant="ghost" onClick={() => setTemplateName(null)}>
                    Discard
                  </Button>
                </div>
              </Field>
            </div>
          ))}
        {formError && <ErrorNote>{formError}</ErrorNote>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
