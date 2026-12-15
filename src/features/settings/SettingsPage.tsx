import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { CloudOff, LogOut, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { useDerived, useLedger, useService, useSettings, useStoreContext, useSync } from '../../app/StoreContext';
import { useToast } from '../../components/Toast';
import { Badge, Button, Card, Field, InfoNote, PageHeader, Select, Tabs } from '../../components/ui';
import { COMMON_CURRENCIES, LOCALES } from '../../domain/defaults';
import { DATE_FORMATS, type Settings } from '../../types/schemas';
import { formatDayKey } from '../../lib/dates';
import { APP_NAME, APP_VERSION, PUBLISHER, TAGLINE } from '../../lib/version';
import { CategoriesPanel, RulesPanel } from './CategoriesRules';
import { DataPanel } from './DataPanel';
import changelog from '../../../CHANGELOG.md?raw';

type Tab = 'general' | 'categories' | 'rules' | 'data' | 'privacy' | 'about';
const TABS: { value: Tab; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'categories', label: 'Categories' },
  { value: 'rules', label: 'Rules' },
  { value: 'data', label: 'Data' },
  { value: 'privacy', label: 'Privacy & sync' },
  { value: 'about', label: 'About' },
];

export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const initial = params.get('tab') as Tab | null;
  const [tab, setTabState] = useState<Tab>(initial && TABS.some((t) => t.value === initial) ? initial : 'general');
  const setTab = (t: Tab) => {
    setTabState(t);
    setParams(t === 'general' ? {} : { tab: t }, { replace: true });
  };
  return (
    <>
      <PageHeader title="Settings" />
      <Tabs label="Settings sections" value={tab} onChange={setTab} items={TABS} />
      <div className="mt-4">
        {tab === 'general' && <General />}
        {tab === 'categories' && <CategoriesPanel />}
        {tab === 'rules' && <RulesPanel />}
        {tab === 'data' && <DataPanel />}
        {tab === 'privacy' && <PrivacySync />}
        {tab === 'about' && <About />}
      </div>
    </>
  );
}

function timeZones(current: string): string[] {
  const fn = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  const list = fn ? fn('timeZone') : ['Asia/Bangkok', 'Asia/Tokyo', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'UTC'];
  return list.includes(current) ? list : [current, ...list];
}

function General() {
  const settings = useSettings();
  const service = useService();
  const toast = useToast();
  const snap = useLedger();
  const { activeAccounts } = useDerived();
  const zones = useMemo(() => timeZones(settings.timeZone), [settings.timeZone]);
  const currencies = Array.from(new Set([settings.currency, ...COMMON_CURRENCIES, ...snap.accounts.map((a) => a.currency)])).sort();
  const update = (patch: Partial<Settings>) =>
    void service
      .updateSettings(settings, patch)
      .then(() => toast.success('Saved'))
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not save'));
  const sample = '2026-03-09';

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Display" id="set-display">
        <div className="space-y-3">
          <Field label="Display currency" htmlFor="s-cur" hint="Used for totals, reports and new accounts. Existing amounts keep the currency they were recorded in and are never converted or reinterpreted.">
            <Select id="s-cur" value={settings.currency} onChange={(e) => update({ currency: e.target.value })}>
              {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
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
          <Field label="Theme" htmlFor="s-theme">
            <Select id="s-theme" value={settings.theme} onChange={(e) => update({ theme: e.target.value as Settings['theme'] })}>
              <option value="system">Match system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Field>
        </div>
      </Card>
      <Card title="Defaults" id="set-defaults">
        <Field label="Default account" htmlFor="s-acct" hint="Preselected when you add a transaction or import a CSV.">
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
  const { mode, user, signOut, exitDemo, store } = useStoreContext();
  const sync = useSync();
  const snap = useLedger();
  const service = useService();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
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
          <li>Browser storage is not encrypted by FoundyLedger. Anyone with access to this device profile could read it. Use encrypted backups when you store copies elsewhere.</li>
          <li>FoundyLedger has no analytics, advertising or tracking, and never asks for bank logins, PINs or full account numbers.</li>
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
                if (sync.pendingWrites > 0 && !window.confirm('Some changes have not uploaded yet and will be lost if you sign out now. Sign out anyway?')) return;
                setBusy(true);
                await signOut();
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

      {sync.conflicts.length > 0 && (
        <Card title="Changes that were not saved" id="priv-conflicts" className="lg:col-span-2">
          <InfoNote tone="warn">
            These edits from this device were rejected because the same item was changed elsewhere first (or the change was invalid). Nothing was overwritten. Compare and choose which version to keep.
          </InfoNote>
          <ul className="mt-3 space-y-3">
            {sync.conflicts.map((c) => {
              const current = (snap[c.collection as keyof typeof snap] as unknown as { id: string; rev: number }[] | undefined)?.find?.((x) => x.id === c.entityId);
              return (
                <li key={c.id} className="rounded-[3px] border border-rule p-3">
                  <p className="text-sm font-medium">{c.collection} · {c.entityId}</p>
                  <p className="text-xs text-muted">{c.reason}</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div>
                      <p className="label mb-1">Your rejected edit</p>
                      <pre className="max-h-48 overflow-auto rounded-[3px] bg-surface-2 p-2 text-xs">{JSON.stringify(c.attempted, null, 2)}</pre>
                    </div>
                    <div>
                      <p className="label mb-1">Currently saved</p>
                      <pre className="max-h-48 overflow-auto rounded-[3px] bg-surface-2 p-2 text-xs">{current ? JSON.stringify(current, null, 2) : 'Not present (deleted or not yet loaded)'}</pre>
                    </div>
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Button
                      size="sm"
                      icon={<RefreshCw className="size-3.5" />}
                      disabled={c.collection === 'auditLog'}
                      onClick={() =>
                        void service
                          .reapplyConflict(c, current)
                          .then(() => toast.success('Your edit was applied'))
                          .catch((e: unknown) => toast.error(e instanceof Error ? e.message : 'Could not apply'))
                      }
                    >
                      Keep my edit
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => store.dismissConflict(c.id)}>Keep saved version</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

function About() {
  return (
    <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
      <Card>
        <div className="flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}mark.svg`} alt="" className="size-10" />
          <div>
            <p className="font-semibold">{APP_NAME}</p>
            <p className="text-sm text-muted">{TAGLINE}</p>
          </div>
        </div>
        <dl className="mt-4 space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted">Version</dt><dd className="tnum">{APP_VERSION}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Publisher</dt><dd>{PUBLISHER}</dd></div>
          <div className="flex justify-between"><dt className="text-muted">Data schema</dt><dd className="tnum">v2</dd></div>
        </dl>
        <p className="mt-4 flex items-start gap-2 text-xs text-muted">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" />
          FoundyLedger is a record-keeping tool. It is not financial, tax or legal advice, and it does not connect to your bank.
        </p>
      </Card>
      <Card title="Changelog" id="about-changelog">
        <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap font-sans text-sm leading-relaxed">{changelog.replace(/^# .*\n+/, '')}</pre>
      </Card>
    </div>
  );
}
