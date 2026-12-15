/** Create / edit an account. Never asks for account numbers, passwords, PINs or OTPs. */
import { useState } from 'react';
import { useService, useSettings } from '../../app/StoreContext';
import type { Account } from '../../types/schemas';
import { ACCOUNT_TYPES } from '../../types/schemas';
import { ACCOUNT_TYPE_ICONS, ACCOUNT_TYPE_LABELS, COMMON_CURRENCIES, THAI_BANK_PRESETS } from '../../domain/defaults';
import { minorToDecimalString, parseMoney } from '../../lib/money';
import { fromLocalInputValue, toLocalInputValue } from '../../lib/dates';
import { Button, ErrorNote, Field, Input, Select, Textarea, cx } from '../../components/ui';
import { ICON_NAMES, Icon } from '../../components/Icon';

const COLORS = ['#3339a9', '#4e2a84', '#138f2d', '#1ba5e0', '#1e4598', '#c4502f', '#b8456a', '#5f7a1f', '#8a5a00', '#5c585b'];

export function AccountForm({
  account,
  onDone,
  onCancel,
  submitLabel,
  compact,
}: {
  account?: Account;
  onDone: (a: Account) => void;
  onCancel?: () => void;
  submitLabel?: string;
  compact?: boolean;
}) {
  const service = useService();
  const settings = useSettings();
  const [type, setType] = useState<Account['type']>(account?.type ?? 'bank');
  const [name, setName] = useState(account?.name ?? '');
  const [institution, setInstitution] = useState(account?.institution ?? '');
  const [currency, setCurrency] = useState(account?.currency ?? settings.currency);
  const [opening, setOpening] = useState(account ? minorToDecimalString(account.openingBalanceMinor, account.currency) : '');
  const [openingDate, setOpeningDate] = useState(toLocalInputValue(account?.openingDate ?? new Date(), settings.timeZone).slice(0, 10));
  const [icon, setIcon] = useState(account?.icon ?? ACCOUNT_TYPE_ICONS.bank);
  const [color, setColor] = useState(account?.color ?? COLORS[0]!);
  const [notes, setNotes] = useState(account?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const applyPreset = (key: string) => {
    const p = THAI_BANK_PRESETS.find((b) => b.key === key);
    if (!p) return;
    setType('bank');
    setInstitution(p.name);
    setIcon('landmark');
    setColor(p.color);
    if (!name.trim()) setName(p.name);
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Give the account a name, e.g. “SCB” or “Cash”.';
    const money = parseMoney(opening || '0', currency, { allowNegative: true });
    if (!money.ok) e.opening = money.error;
    const date = fromLocalInputValue(`${openingDate}T00:00`, settings.timeZone);
    if (!date) e.openingDate = 'Choose a valid date.';
    setErrors(e);
    if (Object.keys(e).length || !money.ok || !date) return;
    setBusy(true);
    setFormError(null);
    try {
      const fields = {
        name: name.trim(),
        type,
        currency,
        openingBalanceMinor: money.minor,
        openingDate: date,
        icon,
        color,
        institution: institution.trim() || undefined,
        notes: notes.trim() || undefined,
      };
      const saved = account ? await service.updateAccount(account, fields) : await service.createAccount(fields);
      onDone(saved);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      {!account && (
        <div>
          <p className="mb-1.5 text-xs font-medium">Thai bank presets (optional)</p>
          <div className="flex flex-wrap gap-1.5">
            {THAI_BANK_PRESETS.map((b) => (
              <button key={b.key} type="button" className={cx('chip cursor-pointer hover:bg-surface-2', institution === b.name && 'border-blue text-blue')} onClick={() => applyPreset(b.key)} title={b.fullName}>
                <span className="size-2 rounded-full" style={{ background: b.color }} aria-hidden />
                {b.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Account type" htmlFor="acct-type">
          <Select
            id="acct-type"
            value={type}
            onChange={(e) => {
              const t = e.target.value as Account['type'];
              setType(t);
              setIcon(ACCOUNT_TYPE_ICONS[t]);
            }}
          >
            {ACCOUNT_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACCOUNT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Account name" htmlFor="acct-name" error={errors.name}>
          <Input id="acct-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. SCB Everyday" invalid={!!errors.name} maxLength={80} autoComplete="off" />
        </Field>
        <Field label="Currency" htmlFor="acct-currency" hint={account ? 'Currency cannot change after creation.' : undefined}>
          <Select id="acct-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={!!account}>
            {[...new Set([currency, ...COMMON_CURRENCIES])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Bank or provider (optional)" htmlFor="acct-inst">
          <Input id="acct-inst" value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="e.g. SCB" maxLength={40} autoComplete="off" />
        </Field>
        <Field label={`Opening balance (${currency})`} htmlFor="acct-opening" error={errors.opening} hint="The balance on the opening date. Negative is allowed.">
          <Input id="acct-opening" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0.00" invalid={!!errors.opening} className="tnum" autoComplete="off" />
        </Field>
        <Field label="Opening balance date" htmlFor="acct-date" error={errors.openingDate} hint="Transactions before this date are not counted.">
          <Input id="acct-date" type="date" value={openingDate} onChange={(e) => setOpeningDate(e.target.value)} invalid={!!errors.openingDate} />
        </Field>
      </div>
      {!compact && (
        <>
          <div>
            <p className="mb-1.5 text-xs font-medium">Icon and colour</p>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icon">
              {ICON_NAMES.slice(0, 12).map((n) => (
                <button key={n} type="button" role="radio" aria-checked={icon === n} aria-label={n} onClick={() => setIcon(n)} className={cx('flex size-8 items-center justify-center rounded-[3px] border', icon === n ? 'border-blue bg-wash' : 'border-rule')}>
                  <Icon name={n} />
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
              {COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={`Colour ${c}`} onClick={() => setColor(c)} className={cx('size-7 rounded-[3px] border-2', color === c ? 'border-ink' : 'border-transparent')} style={{ background: c }} />
              ))}
            </div>
          </div>
          <Field label="Notes (optional)" htmlFor="acct-notes" hint="Do not store account numbers, passwords or PINs here.">
            <Textarea id="acct-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </Field>
        </>
      )}
      {formError && <ErrorNote>{formError}</ErrorNote>}
      <div className="flex justify-end gap-2">
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" loading={busy}>
          {submitLabel ?? (account ? 'Save changes' : 'Create account')}
        </Button>
      </div>
    </form>
  );
}
