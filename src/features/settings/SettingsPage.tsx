import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CloudOff, Database, Info, ListChecks, LogOut, Monitor, Moon, ShieldCheck, SlidersHorizontal, Sun, Tags, Trash2 } from 'lucide-react';
import { useDerived, useLedger, useService, useSettings, useStoreContext, useSync } from '../../app/StoreContext';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, Field, PageHeader, Select, cx } from '../../components/ui';
import { LogoMark } from '../../components/Logo';
import { COMMON_CURRENCIES, LOCALES, defaultSettings } from '../../domain/defaults';
import { DATE_FORMATS, SCHEMA_VERSION, type Settings } from '../../types/schemas';
import { formatDayKey } from '../../lib/dates';
import { formatMoney } from '../../lib/money';
import { APP_NAME, APP_VERSION, PUBLISHER, TAGLINE } from '../../lib/version';
import { CategoriesPanel, RulesPanel } from './CategoriesRules';
import { Conflicts } from './Conflicts';
import { DataPanel } from './DataPanel';
import changelog from '../../../CHANGELOG.md?raw';

type Tab = 'general' | 'categories' | 'rules' | 'data' | 'privacy' | 'about';
const TABS = [
  { value: 'general', label: 'General', icon: SlidersHorizontal },
  { value: 'categories', label: 'Categories', icon: Tags },
  { value: 'rules', label: 'Rules', icon: ListChecks },
  { value: 'data', label: 'Data', icon: Database },
  { value: 'privacy', label: 'Privacy & sync', icon: ShieldCheck },
  { value: 'about', label: 'About', icon: Info },
] as const;

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const conflicts = useSync().conflicts.length;
  const requested = params.get('tab');
  // The URL is the single source of truth, so links to a section work while the page is open.
  const tab: Tab = TABS.find((t) => t.value === requested)?.value ?? 'general';
  const setTab = (t: Tab) => setParams(t === 'general' ? {} : { tab: t }, { replace: true });
  const listRef = useRef<HTMLDivElement>(null);

  // On narrow screens the section bar scrolls sideways: keep the current section in view.
  useEffect(() => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (list && el) list.scrollLeft = el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2;
  }, [tab]);

  const onKeyDown = (e: KeyboardEvent) => {
    const i = TABS.findIndex((t) => t.value === tab);
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : step ? (i + step + TABS.length) % TABS.length : null;
    if (next === null) return;
    e.preventDefault();
    setTab(TABS[next]!.value);
    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start">
        <div
          ref={listRef}
          role="tablist"
          aria-label="Settings sections"
          onKeyDown={onKeyDown}
          className="relative -mx-3 flex min-w-0 gap-1 overflow-x-auto px-3 py-1 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:sticky lg:top-4 lg:flex-col lg:overflow-visible"
        >
          {TABS.map(({ value, label, icon: TabIcon }) => (
            <button
              key={value}
              id={`settings-tab-${value}`}
              role="tab"
              type="button"
              aria-selected={tab === value}
              aria-controls="settings-panel"
              tabIndex={tab === value ? 0 : -1}
              onClick={() => setTab(value)}
              className={cx(
                'flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[var(--radius-brand)] px-3 text-sm transition-colors',
                tab === value ? 'bg-wash font-semibold text-ink' : 'text-muted hover:bg-surface-2 hover:text-ink',
              )}
            >
              <TabIcon className={cx('size-4', tab === value && 'text-orange-text')} aria-hidden />
              {label}
              {value === 'privacy' && conflicts > 0 && (
                <Badge tone="bad" className="lg:ml-auto">
                  {conflicts}
                  <span className="sr-only"> unsaved changes</span>
                </Badge>
              )}
            </button>
          ))}
        </div>
        <div id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`} className="min-w-0">
          {tab === 'general' && <General />}
          {tab === 'categories' && <CategoriesPanel />}
          {tab === 'rules' && <RulesPanel />}
          {tab === 'data' && <DataPanel />}
          {tab === 'privacy' && <PrivacySync />}
          {tab === 'about' && <About />}
        </div>
      </div>
    </>
  );
}

function timeZones(current: string): string[] {
  const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  const list = fn ? fn('timeZone') : ['Asia/Bangkok', 'Asia/Tokyo', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'];
  return list.includes(current) ? list : [current, ...list];
}

const THEMES = [
  { value: 'light', label: 'Light', hint: 'Warm paper', icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Low light', icon: Moon },
  { value: 'system', label: 'System', hint: 'Follows device', icon: Monitor },
] as const;

const currencyNames = new Intl.DisplayNames(['en'], { type: 'currency' });

function General() {
  const settings = useSettings();
  const service = useService();
  const toast = useToast();
  const snap = useLedger();
  const { activeAccounts } = useDerived();
  const zones = useMemo(() => timeZones(settings.timeZone), [settings.timeZone]);
  const appDefault = defaultSettings(settings.updatedAt).currency;
  const currencies = Array.from(new Set([appDefault, settings.currency, ...COMMON_CURRENCIES, ...snap.accounts.map((a) => a.currency)]));
  const update = (patch: Partial<Settings>) =>
    void service
      .updateSettings(settings, patch)
      .then(() => toast.success('Saved'))
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not save'));
  const sample = '2026-03-09';
  const money = (minor: number, opts?: { compact?: boolean; sign?: boolean }) => formatMoney(minor, settings.currency, settings.locale, opts);
  const preview = [
    { label: 'Balance', value: money(12_345_678) },
    { label: 'Money in', value: money(850_050, { sign: true }) },
    { label: 'Money out', value: money(-12_900, { sign: true }) },
    { label: 'On charts', value: money(125_000_000, { compact: true }) },
    { label: 'Date', value: formatDayKey(sample, settings.dateFormat) },
  ];

  return (
    <div className="grid grid-cols-1 gap-4">
      <Card title="Appearance" id="set-appearance">
        <fieldset>
          <legend className="sr-only">Theme</legend>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {THEMES.map(({ value, label, hint, icon: ThemeIcon }) => (
              <label
                key={value}
                className={cx(
                  'relative flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-[var(--radius-brand)] border-2 px-2 py-3 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-orange-text',
                  settings.theme === value ? 'border-orange bg-wash' : 'border-rule hover:border-rule-strong',
                )}
              >
                <input type="radio" name="theme" value={value} checked={settings.theme === value} onChange={() => update({ theme: value })} className="sr-only" />
                <ThemeIcon className="size-5" aria-hidden />
                <span className="text-sm font-medium">{label}</span>
                <span className="hidden text-xs text-muted sm:block">{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </Card>

      <Card title="Currency and formats" id="set-display">
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
          <div className="space-y-3">
            <Field label="Display currency" htmlFor="s-cur" hint="Used for totals, reports and new accounts. Existing amounts keep the currency they were recorded in and are never converted or reinterpreted.">
              <Select id="s-cur" value={settings.currency} onChange={(e) => update({ currency: e.target.value })}>
                {currencies.map((c) => <option key={c} value={c}>{c} · {currencyNames.of(c)}{c === appDefault ? ' (default)' : ''}</option>)}
              </Select>
            </Field>
            <Field label="Number format" htmlFor="s-locale">
              <Select id="s-locale" value={settings.locale} onChange={(e) => update({ locale: e.target.value })}>
                {LOCALES.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
              </Select>
            </Field>
            <Field label="Date format" htmlFor="s-date">
              <Select id="s-date" value={settings.dateFormat} onChange={(e) => update({ dateFormat: e.target.value as Settings['dateFormat'] })}>
                {DATE_FORMATS.map((f) => <option key={f} value={f}>{formatDayKey(sample, f)}</option>)}
              </Select>
            </Field>
            <Field label="Time zone" htmlFor="s-tz" hint="Decides which day a transaction belongs to. Stored times are not changed.">
              <Select id="s-tz" value={settings.timeZone} onChange={(e) => update({ timeZone: e.target.value })}>
                {zones.map((z) => <option key={z} value={z}>{z}</option>)}
              </Select>
            </Field>
          </div>
          <div className="self-start rounded-[var(--radius-brand)] bg-surface-2 p-4" role="group" aria-label="Formatting preview">
            <p className="label mb-2">Preview</p>
            <dl className="space-y-2 text-sm">
              {preview.map((p) => (
                <div key={p.label} className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <dt className="text-muted">{p.label}</dt>
                  <dd className="tnum font-medium">{p.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </Card>

      <Card title="Defaults" id="set-defaults">
        <Field label="Default account" htmlFor="s-acct" hint="Preselected when you add a transaction or import a CSV." className="max-w-md">
          <Select id="s-acct" value={settings.defaultAccountId ?? ''} onChange={(e) => update({ defaultAccountId: e.target.value || undefined })}>
            <option value="">None</option>
            {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
          </Select>
        </Field>
      </Card>
    </div>
  );
}

const STATUS_COPY = { synced: 'Synced', syncing: 'Syncing', offline: 'Offline', error: 'Sync error', local: 'Saved on this device' } as const;

function PrivacySync() {
  const { mode, user, signOut, exitDemo } = useStoreContext();
  const sync = useSync();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="Where your data lives" id="priv-where">
        <ul className="space-y-2 text-sm">
          {mode === 'cloud' && (
            <>
              <li>Your ledger is stored in Google Cloud Firestore under your Google account ({user?.email ?? 'signed in'}), with an offline copy in this browser so the app works without a connection.</li>
              <li>Security rules only allow your signed-in account to read or write your records. Other users cannot see them.</li>
              <li><strong>Your data is not end-to-end encrypted.</strong> It is encrypted in transit and at rest by Google, but it is readable by the Firebase project’s administrators and by Google as the service provider.</li>
            </>
          )}
          {mode === 'local' && <li>Your ledger is stored only in this browser (IndexedDB). It is not uploaded anywhere. Clearing site data or losing this device deletes it, so export backups regularly.</li>}
          {mode === 'demo' && <li>You are using demo mode with synthetic data stored only in this browser. Leaving demo mode deletes it.</li>}
          <li>Browser storage is not encrypted by FoundyFlow. Anyone with access to this device profile could read it. Use encrypted backups when you store copies elsewhere.</li>
          <li>FoundyFlow has no analytics, advertising or tracking, and never asks for bank logins, PINs or full account numbers.</li>
        </ul>
      </Card>

      <Card title="Sync" id="priv-sync">
        {mode === 'cloud' ? (
          <div className="space-y-3 text-sm">
            <p className="flex items-center gap-2">
              Status: <Badge tone={sync.status === 'synced' ? 'ok' : sync.status === 'error' ? 'bad' : sync.status === 'offline' ? 'warn' : 'blue'}>{STATUS_COPY[sync.status]}</Badge>
              {sync.pendingWrites > 0 && <span className="text-muted">{sync.pendingWrites} change(s) waiting to upload</span>}
            </p>
            {sync.lastError && <p className="text-bad">{sync.lastError}</p>}
            {sync.status === 'offline' && (
              <p className="flex items-center gap-2 text-muted"><CloudOff className="size-4" /> Changes are kept on this device and upload automatically when you reconnect.</p>
            )}
            <p className="text-muted">Signing out removes the offline copy from this browser. Changes that have not uploaded yet would be lost, so wait for “Synced” first.</p>
            <Button
              icon={<LogOut className="size-4" />}
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await signOut(); // asks first if changes have not uploaded yet
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : 'Could not sign out');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Sign out and clear this device
            </Button>
          </div>
        ) : mode === 'demo' ? (
          <div className="space-y-3 text-sm">
            <p>Demo data never syncs.</p>
            <Button icon={<Trash2 className="size-4" />} onClick={() => void exitDemo()}>Leave demo and delete demo data</Button>
          </div>
        ) : (
          <p className="text-sm text-muted">Cloud sync is not configured in this build, so everything stays on this device.</p>
        )}
      </Card>

      <Conflicts />
    </div>
  );
}

function About() {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
      <Card>
        <div className="flex items-center gap-3">
          <LogoMark className="size-10" />
          <div>
            <p className="font-semibold">{APP_NAME}</p>
            <p className="text-sm text-muted">{TAGLINE}</p>
          </div>
        </div>
        <dl className="mt-4 space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted">Version</dt><dd className="tnum">{APP_VERSION}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Publisher</dt><dd>{PUBLISHER}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Data schema</dt><dd className="tnum">v{SCHEMA_VERSION}</dd></div>
        </dl>
        <p className="mt-4 flex items-start gap-2 text-xs text-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          FoundyFlow is a record-keeping tool. It is not financial, tax or legal advice, and it does not connect to your bank.
        </p>
      </Card>
      <Card title="Changelog" id="about-changelog">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap font-sans text-sm leading-relaxed">{changelog.replace(/^# .*\n+/, '')}</pre>
      </Card>
    </div>
  );
}
