import { useRef, useState } from 'react';
import { Download, FileUp, KeyRound, Lock, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useDerived, useLedger, useService, useSettings, useStoreContext, useSync } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { useToast } from '../../components/Toast';
import { ConfirmDialog } from '../../components/Modal';
import { Badge, Button, Card, ErrorNote, Field, InfoNote, Input, Select, cx } from '../../components/ui';
import { buildBackup, buildEncryptedBackup, parseBackup, BackupError, type ParsedBackup } from '../../lib/backup';
import { previewImport, transactionsToCsv, type ImportPreview } from '../../lib/csv';
import { downloadText, readFileText } from '../../lib/download';
import { MIN_PASSPHRASE_LENGTH } from '../../lib/crypto';
import { suggestCategory } from '../../domain/categorize';

export function DataPanel() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <BackupCard />
      <RestoreCard />
      <CsvCard />
      <DangerCard />
    </div>
  );
}

// -------------------------------------------------------------------- Backup
function BackupCard() {
  const { store } = useStoreContext();
  const fmt = useFormat();
  const toast = useToast();
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'plain' | 'enc' | null>(null);
  const name = (suffix: string) => `foundyledger-backup-${fmt.today()}${suffix}.json`;

  const exportPlain = async () => {
    setBusy('plain');
    try {
      downloadText(name(''), buildBackup(await store.exportAll()));
      toast.success('Backup downloaded');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create the backup');
    } finally {
      setBusy(null);
    }
  };
  const exportEncrypted = async () => {
    if (pass.length < MIN_PASSPHRASE_LENGTH) return setError(`Use at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    if (pass !== pass2) return setError('The passphrases do not match.');
    setError(null);
    setBusy('enc');
    try {
      downloadText(name('-encrypted'), await buildEncryptedBackup(await store.exportAll(), pass));
      setPass('');
      setPass2('');
      toast.success('Encrypted backup downloaded');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the backup');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card title="Back up" id="data-backup">
      <p className="text-sm text-muted">A backup contains every account, transaction, category, rule, budget, recurring item, savings goal, template, reconciliation and history entry.</p>
      <div className="mt-3">
        <Button icon={<Download className="size-4" />} loading={busy === 'plain'} onClick={() => void exportPlain()}>Download backup (JSON)</Button>
        <p className="mt-1.5 text-xs text-warn">Plain backups are readable by anyone who gets the file.</p>
      </div>
      <form className="mt-4 space-y-2 border-t border-rule pt-4" noValidate onSubmit={(e) => { e.preventDefault(); void exportEncrypted(); }}>
        <p className="flex items-center gap-1.5 text-sm font-medium"><Lock className="size-4" /> Encrypted backup</p>
        <p className="text-xs text-muted">AES-256-GCM with a key derived from your passphrase (PBKDF2, 600,000 rounds). If you forget the passphrase the backup cannot be opened by anyone.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Passphrase" htmlFor="bk-pass">
            <Input id="bk-pass" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />
          </Field>
          <Field label="Repeat passphrase" htmlFor="bk-pass2">
            <Input id="bk-pass2" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} />
          </Field>
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button type="submit" icon={<KeyRound className="size-4" />} loading={busy === 'enc'}>Download encrypted backup</Button>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------- Restore
function RestoreCard() {
  const { mode } = useStoreContext();
  const sync = useSync();
  const offline = mode === 'cloud' && sync.status === 'offline';
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [needsPass, setNeedsPass] = useState(false);
  const [pass, setPass] = useState('');
  const [parsed, setParsed] = useState<ParsedBackup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setText(null);
    setParsed(null);
    setNeedsPass(false);
    setPass('');
    setError(null);
    if (fileRef.current) fileRef.current.value = '';
  };
  const tryParse = async (t: string, passphrase?: string) => {
    setBusy(true);
    setError(null);
    try {
      setParsed(await parseBackup(t, passphrase));
      setNeedsPass(false);
    } catch (e) {
      if (e instanceof BackupError && /passphrase/i.test(e.message) && !passphrase) setNeedsPass(true);
      else setError(e instanceof Error ? e.message : 'This file could not be read.');
    } finally {
      setBusy(false);
    }
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    reset();
    setFileName(f.name);
    try {
      const t = await readFileText(f);
      setText(t);
      await tryParse(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the file.');
    }
  };

  return (
    <Card title="Restore" id="data-restore">
      <p className="text-sm text-muted">
        Restoring <strong>replaces all current data</strong> {mode === 'cloud' ? 'in your cloud ledger on every signed-in device' : 'on this device'} with the backup. Download a backup of the current data first if you might need it.
      </p>
      <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" id="restore-file" onChange={(e) => void onFile(e.target.files?.[0])} />
      <Button className="mt-3" icon={<Upload className="size-4" />} onClick={() => fileRef.current?.click()}>Choose backup file…</Button>
      {fileName && <p className="mt-2 text-xs text-muted">{fileName}</p>}
      {needsPass && text && (
        <form className="mt-3 flex items-end gap-2" noValidate onSubmit={(e) => { e.preventDefault(); void tryParse(text, pass); }}>
          <Field label="This backup is encrypted. Passphrase" htmlFor="rs-pass" className="flex-1">
            <Input id="rs-pass" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} />
          </Field>
          <Button type="submit" loading={busy}>Unlock</Button>
        </form>
      )}
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      {parsed && (
        <div className="mt-3 rounded-[var(--radius-brand)] border border-rule p-3 text-sm">
          <p className="font-medium">Backup checked: valid</p>
          <p className="text-xs text-muted">Created {fmt.dateTime(parsed.exportedAt)} by version {parsed.appVersion}</p>
          <ul className="mt-2 grid grid-cols-2 gap-x-4 text-xs">
            {(['accounts', 'transactions', 'categories', 'rules', 'budgets', 'recurring', 'goals', 'templates', 'reconciliations', 'auditLog'] as const).map((k) => (
              <li key={k} className="flex justify-between"><span className="text-muted">{k === 'auditLog' ? 'history entries' : k}</span><span className="tnum">{parsed.counts[k]}</span></li>
            ))}
          </ul>
          <div className="mt-3 flex gap-2">
            <Button variant="danger" icon={<RotateCcw className="size-4" />} disabled={offline} onClick={() => setConfirming(true)}>Replace my data with this backup</Button>
            <Button variant="ghost" onClick={reset}>Cancel</Button>
          </div>
          {offline && <p className="mt-1.5 text-xs text-muted">Connect to the internet to restore into your cloud ledger.</p>}
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title="Replace all data?"
        danger
        requireText="RESTORE"
        confirmLabel="Restore backup"
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          if (!parsed) return;
          await service.restoreBackup(parsed.data);
          toast.success('Backup restored');
          reset();
        }}
      >
        Everything currently in FoundyFlow{mode === 'cloud' ? ' (including other devices)' : ''} will be deleted and replaced with the backup. This cannot be undone.
      </ConfirmDialog>
    </Card>
  );
}

// ----------------------------------------------------------------------- CSV
function CsvCard() {
  const snap = useLedger();
  const settings = useSettings();
  const service = useService();
  const toast = useToast();
  const fmt = useFormat();
  const { activeAccounts, categoriesById } = useDerived();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [accountId, setAccountId] = useState(settings.defaultAccountId ?? activeAccounts[0]?.id ?? '');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Lines of possible duplicates the user chose to import anyway. */
  const [included, setIncluded] = useState<ReadonlySet<number>>(new Set());

  const run = (t: string, acct: string) => {
    setIncluded(new Set());
    try {
      setPreview(
        previewImport(t, {
          accounts: snap.accounts,
          categories: snap.categories,
          existing: snap.transactions,
          defaultAccountId: acct,
          timeZone: settings.timeZone,
          suggestCategory: (m, kind) => {
            const id = suggestCategory(m, snap.rules, snap.categories);
            return id && categoriesById.get(id)?.kind === kind ? id : undefined;
          },
        }),
      );
      setError(null);
    } catch (e) {
      setPreview(null);
      setError(e instanceof Error ? e.message : 'This file could not be read as CSV.');
    }
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    try {
      const t = await readFileText(f, 10 * 1024 * 1024);
      setText(t);
      run(t, accountId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the file.');
    }
  };
  const cancel = () => {
    setText(null);
    setPreview(null);
    setFileName('');
    setIncluded(new Set());
    if (fileRef.current) fileRef.current.value = '';
  };
  const toImport = preview ? preview.rows.flatMap((r) => (r.tx && (r.status === 'ok' || (r.status === 'possible' && included.has(r.line))) ? [r.tx] : [])) : [];
  const toggle = (line: number, on: boolean) => {
    const next = new Set(included);
    if (on) next.add(line);
    else next.delete(line);
    setIncluded(next);
  };
  const skippedPossible = preview ? preview.possible - included.size : 0;

  return (
    <Card title="CSV import and export" id="data-csv" className="min-w-0 lg:col-span-2">
      <div className="flex flex-wrap gap-2">
        <Button
          icon={<Download className="size-4" />}
          onClick={() => downloadText(`foundyledger-transactions-${fmt.today()}.csv`, transactionsToCsv(snap.transactions, snap.accounts, snap.categories, settings.timeZone), 'text/csv')}
        >
          Export all transactions (CSV)
        </Button>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="sr-only" id="csv-file" onChange={(e) => void onFile(e.target.files?.[0])} />
        <Button icon={<FileUp className="size-4" />} onClick={() => fileRef.current?.click()}>Import CSV…</Button>
      </div>
      <p className="mt-2 text-xs text-muted">
        Columns: date (YYYY-MM-DD or DD/MM/YYYY), amount, and optionally time, type, currency, account, to_account, category, merchant, description, notes, tags. Rows already imported are skipped. Rows that look like something you entered by hand are left out unless you include them.
      </p>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      {text && preview && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Account for rows without one" htmlFor="csv-acct">
              <Select id="csv-acct" value={accountId} onChange={(e) => { setAccountId(e.target.value); run(text, e.target.value); }}>
                {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </Select>
            </Field>
            <p className="text-sm">
              <span className="font-medium">{fileName}</span>: <Badge tone="ok">{preview.ok.length} ready</Badge>{' '}
              <Badge tone="neutral">{preview.duplicates} already imported</Badge>{' '}
              {preview.possible > 0 && <><Badge tone="warn">{preview.possible} possible duplicate{preview.possible === 1 ? '' : 's'}</Badge>{' '}</>}
              <Badge tone={preview.errors ? 'bad' : 'neutral'}>{preview.errors} with errors</Badge>
            </p>
          </div>
          {preview.missingColumns.length > 0 && <ErrorNote>Missing required columns: {preview.missingColumns.join(', ')}</ErrorNote>}
          {preview.rows.length > 0 && (
            <div className="max-h-80 overflow-auto rounded-[var(--radius-brand)] border border-rule" tabIndex={0} role="region" aria-label="Import preview">
              <table className="table">
                <thead>
                  <tr><th>Line</th><th>Status</th><th>Date</th><th>Type</th><th>Description</th><th>Category</th><th className="text-right">Amount</th><th>Notes</th></tr>
                </thead>
                <tbody>
                  {preview.rows.filter((r, i) => i < 200 || r.status === 'possible').map((r) => (
                    <tr key={r.line} className={cx(r.status === 'error' && 'bg-bad-wash', r.status === 'duplicate' && 'opacity-60', r.status === 'possible' && 'bg-warn-wash')}>
                      <td className="tnum">{r.line}</td>
                      <td className="whitespace-nowrap">
                        {r.status === 'possible' ? (
                          <>
                            <Badge tone="warn">possible duplicate</Badge>
                            <label className="mt-1 flex min-h-8 cursor-pointer items-center gap-1.5 text-xs">
                              <input type="checkbox" className="size-4" checked={included.has(r.line)} onChange={(e) => toggle(r.line, e.target.checked)} aria-label={`Include line ${r.line} anyway`} />
                              Include
                            </label>
                          </>
                        ) : (
                          <Badge tone={r.status === 'ok' ? 'ok' : r.status === 'error' ? 'bad' : 'neutral'}>{r.status === 'ok' ? 'ready' : r.status}</Badge>
                        )}
                      </td>
                      <td className="whitespace-nowrap">{r.tx ? fmt.date(r.tx.occurredAt) : ''}</td>
                      <td>{r.tx?.type ?? ''}</td>
                      <td className="max-w-[16rem] truncate">{r.tx ? r.tx.merchant || r.tx.description || '' : ''}</td>
                      <td>{r.tx?.categoryId ? categoriesById.get(r.tx.categoryId)?.name : ''}</td>
                      <td className="num">{r.tx ? fmt.money(r.tx.amountMinor, snap.accounts.find((a) => a.id === r.tx!.accountId)?.currency) : ''}</td>
                      <td className="text-xs text-muted">{r.messages.join(' ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {preview.rows.length > 200 && <p className="text-xs text-muted">Showing the first 200 of {preview.rows.length} rows, plus every possible duplicate.</p>}
          {skippedPossible > 0 && <p className="text-xs text-muted">{skippedPossible} possible duplicate{skippedPossible === 1 ? '' : 's'} will be skipped.</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={!toImport.length}
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await service.importTransactions(toImport, fileName || 'CSV');
                  toast.success(`Imported ${toImport.length} transaction${toImport.length === 1 ? '' : 's'}`);
                  cancel();
                } catch (e) {
                  setError(e instanceof Error ? e.message : 'Import failed. Nothing was imported.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              Import {toImport.length} transaction{toImport.length === 1 ? '' : 's'}
            </Button>
            <Button variant="ghost" onClick={cancel}>Cancel</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// -------------------------------------------------------------------- Danger
function DangerCard() {
  const { mode, signOut } = useStoreContext();
  const service = useService();
  const sync = useSync();
  const [open, setOpen] = useState(false);
  const offline = mode === 'cloud' && sync.status === 'offline';
  return (
    <Card title="Delete all data" id="data-danger" className="lg:col-span-2">
      <InfoNote tone="warn">
        {mode === 'cloud'
          ? 'Permanently deletes every record in your cloud ledger, on all devices, then signs you out and clears this browser. Your Google account itself is not affected.'
          : 'Permanently deletes every record stored in this browser and starts again from the welcome screen.'}{' '}
        Download a backup first if you might need the data.
      </InfoNote>
      <Button className="mt-3" variant="danger" icon={<Trash2 className="size-4" />} disabled={offline} onClick={() => setOpen(true)}>
        Delete all data permanently
      </Button>
      {offline && <p className="mt-1.5 text-xs text-muted">Connect to the internet to delete cloud data.</p>}
      <ConfirmDialog
        open={open}
        title="Delete everything?"
        danger
        requireText="DELETE"
        confirmLabel="Delete permanently"
        onClose={() => setOpen(false)}
        onConfirm={async () => {
          await service.resetAll();
          if (mode === 'cloud') await signOut();
          else window.location.reload();
        }}
      >
        This cannot be undone.
      </ConfirmDialog>
    </Card>
  );
}
