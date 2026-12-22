/** First-launch flow: welcome → preferences → first account (with opening balance) → start. */
import { useState } from 'react';
import { ArrowRight, Check, FlaskConical } from 'lucide-react';
import { useService, useSettings, useStoreContext } from '../../app/StoreContext';
import { useEditor } from '../../app/AppContexts';
import { startDemo } from '../../app/Session';
import { COMMON_CURRENCIES, LOCALES } from '../../domain/defaults';
import { DATE_FORMATS } from '../../types/schemas';
import { formatDayKey } from '../../lib/dates';
import { APP_VERSION, TAGLINE } from '../../lib/version';
import { Button, Field, Select, cx } from '../../components/ui';
import { LogoMark } from '../../components/Logo';
import { AccountForm } from '../accounts/AccountForm';

const STEPS = ['Welcome', 'Preferences', 'First account', 'Start'] as const;

export function Onboarding() {
  const service = useService();
  const settings = useSettings();
  const { mode } = useStoreContext();
  const editor = useEditor();
  const [step, setStep] = useState(0);
  const [prefs, setPrefs] = useState({ currency: settings.currency, locale: settings.locale, dateFormat: settings.dateFormat, theme: settings.theme });
  const [createdName, setCreatedName] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | undefined>(undefined);

  const finish = async (thenAdd: boolean) => {
    await service.updateSettings(settings, { ...prefs, onboardingComplete: true, defaultAccountId: createdId ?? settings.defaultAccountId });
    if (thenAdd) setTimeout(() => editor.open(), 50);
  };

  return (
    <div className="flex min-h-dvh items-start justify-center px-4 py-8 sm:items-center">
      <main className="w-full max-w-xl">
        <ol className="mb-5 flex items-center gap-2" aria-label="Setup progress">
          {STEPS.map((s, i) => (
            <li key={s} className="flex flex-1 flex-col gap-2">
              <span className={cx('h-1.5 rounded-full transition-colors', i <= step ? 'bg-orange-text' : 'bg-rule-strong')} />
              <span className={cx('text-xs', i === step ? 'font-semibold text-ink' : 'text-muted')} aria-current={i === step ? 'step' : undefined}>
                {s}
              </span>
            </li>
          ))}
        </ol>
        <div className="card print-shadow animate-enter p-6 sm:p-10" key={step}>
          {step === 0 && (
            <div>
              <LogoMark className="mb-5 size-11" />
              <p className="label">DevFoundy · v{APP_VERSION}</p>
              <h1 className="mt-1 text-3xl font-bold">Welcome to FoundyFlow</h1>
              <p className="mt-3 leading-relaxed text-muted">{TAGLINE} Record income and spending across your accounts, check them against your real balances, and spot anything that doesn’t add up.</p>
              <p className="mt-4 text-sm text-muted">
                {mode === 'cloud'
                  ? 'Your records sync to your Google account so you can use them on every device.'
                  : 'Your records are stored only in this browser on this device. Export backups regularly from Settings.'}
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button variant="primary" icon={<ArrowRight className="size-4" aria-hidden />} onClick={() => setStep(1)}>
                  Get started
                </Button>
                {mode === 'local' && (
                  <Button icon={<FlaskConical className="size-4" aria-hidden />} onClick={startDemo}>
                    Explore with demo data
                  </Button>
                )}
              </div>
            </div>
          )}
          {step === 1 && (
            <div>
              <h1 className="text-2xl font-bold">Your preferences</h1>
              <p className="mt-1 text-sm text-muted">You can change these any time in Settings.</p>
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <Field label="Main currency" htmlFor="ob-currency" hint="Used for totals and new accounts.">
                  <Select id="ob-currency" value={prefs.currency} onChange={(e) => setPrefs((p) => ({ ...p, currency: e.target.value }))}>
                    {COMMON_CURRENCIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Number format" htmlFor="ob-locale">
                  <Select id="ob-locale" value={prefs.locale} onChange={(e) => setPrefs((p) => ({ ...p, locale: e.target.value }))}>
                    {LOCALES.map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date format" htmlFor="ob-date">
                  <Select id="ob-date" value={prefs.dateFormat} onChange={(e) => setPrefs((p) => ({ ...p, dateFormat: e.target.value as typeof p.dateFormat }))}>
                    {DATE_FORMATS.map((f) => (
                      <option key={f} value={f}>
                        {formatDayKey('2026-12-31', f)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Theme" htmlFor="ob-theme">
                  <Select id="ob-theme" value={prefs.theme} onChange={(e) => setPrefs((p) => ({ ...p, theme: e.target.value as typeof p.theme }))}>
                    <option value="system">Match device</option>
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </Select>
                </Field>
              </div>
              <p className="mt-3 text-xs text-muted">Time zone: {settings.timeZone}</p>
              <div className="mt-6 flex justify-between">
                <Button onClick={() => setStep(0)}>Back</Button>
                <Button variant="primary" onClick={() => setStep(2)}>
                  Continue
                </Button>
              </div>
            </div>
          )}
          {step === 2 && (
            <div>
              <h1 className="text-2xl font-bold">Add your first account</h1>
              <p className="mt-1 text-sm text-muted">
                A bank account, your cash wallet, savings or an e-wallet. Enter the balance it has today (or on the date you start tracking). You’ll never be asked for account numbers or banking passwords.
              </p>
              <div className="mt-5">
                <AccountForm
                  compact
                  submitLabel="Create account"
                  onDone={(a) => {
                    setCreatedName(a.name);
                    setCreatedId(a.id);
                    setStep(3);
                  }}
                />
              </div>
              <div className="mt-4 flex justify-between border-t border-rule pt-4">
                <Button onClick={() => setStep(1)}>Back</Button>
                <Button variant="ghost" onClick={() => setStep(3)}>
                  Skip for now
                </Button>
              </div>
            </div>
          )}
          {step === 3 && (
            <div>
              <span className="mb-4 flex size-10 items-center justify-center rounded-full bg-ok-wash text-ok">
                <Check className="size-5" aria-hidden />
              </span>
              <h1 className="text-2xl font-bold">You’re ready</h1>
              <p className="mt-2 text-muted">
                {createdName ? `“${createdName}” is set up. ` : 'You can add accounts any time from the Accounts page. '}
                Record transactions as they happen, then reconcile against your real balance in the Audit Centre.
              </p>
              <div className="mt-6 flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => void finish(!!createdId)}>
                  {createdId ? 'Record a transaction' : 'Open FoundyFlow'}
                </Button>
                {createdId && <Button onClick={() => void finish(false)}>Go to overview</Button>}
              </div>
            </div>
          )}
        </div>
        {step > 0 && step < 3 && (
          <p className="mt-3 text-center text-xs">
            <button type="button" className="min-h-11 cursor-pointer px-3 text-muted underline underline-offset-4 hover:text-ink" onClick={() => void finish(false)}>
              Skip setup
            </button>
          </p>
        )}
      </main>
    </div>
  );
}
