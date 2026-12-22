import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CheckCircle2, ChevronDown, Download, Eye, Info, RotateCcw, Scale, ShieldCheck, XCircle } from 'lucide-react';
import { useAudit, useEditor } from '../../app/AppContexts';
import { useDerived, useLedger, useService, useSettings, useStoreContext } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { useToast } from '../../components/Toast';
import { Modal } from '../../components/Modal';
import { Badge, Button, Card, EmptyState, ErrorNote, Field, InfoNote, Input, PageHeader, Select, Tabs, Textarea, cx } from '../../components/ui';
import { FINDING_LABELS, type ReviewedFinding, type Severity } from '../../domain/audit';
import { computeBreakdown } from '../../domain/reconciliation';
import type { FindingStatus, Reconciliation } from '../../types/schemas';
import { parseMoney } from '../../lib/money';
import { fromLocalInputValue, toLocalInputValue } from '../../lib/dates';
import { toCsv } from '../../lib/csv';
import { downloadText } from '../../lib/download';

type Tab = 'findings' | 'reconcile' | 'history';
const SEV_TONE: Record<Severity, 'bad' | 'warn' | 'blue'> = { critical: 'bad', warning: 'warn', info: 'blue' };
const SEV_LABEL: Record<Severity, string> = { critical: 'Critical', warning: 'Warning', info: 'Information' };

export default function AuditPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get('reconcile') ? 'reconcile' : 'findings');
  const { outstanding } = useAudit();
  return (
    <>
      <PageHeader title="Audit Centre" description="Check your records against reality: reconcile balances and review anything that looks inconsistent." />
      <Tabs
        label="Audit Centre sections"
        value={tab}
        onChange={setTab}
        items={[
          { value: 'findings', label: `Findings${outstanding.length ? ` (${outstanding.length})` : ''}` },
          { value: 'reconcile', label: 'Reconcile' },
          { value: 'history', label: 'Audit history' },
        ]}
      />
      <div className="mt-4">
        {tab === 'findings' && <Findings onReconcile={() => setTab('reconcile')} />}
        {tab === 'reconcile' && <Reconcile initialAccount={params.get('reconcile') ?? ''} />}
        {tab === 'history' && <History />}
      </div>
    </>
  );
}

// ----------------------------------------------------------------- Findings
function Findings({ onReconcile }: { onReconcile: () => void }) {
  const { findings } = useAudit();
  const [filter, setFilter] = useState<'outstanding' | FindingStatus | 'all'>('outstanding');
  const shown = findings.filter((f) => (filter === 'all' ? true : filter === 'outstanding' ? f.status === 'open' || f.status === 'reviewed' : f.status === filter));
  const counts = { critical: 0, warning: 0, info: 0 } as Record<Severity, number>;
  for (const f of findings) if (f.status === 'open' || f.status === 'reviewed') counts[f.severity]++;
  return (
    <>
      <div className="mb-4 grid grid-cols-3 gap-3">
        {(['critical', 'warning', 'info'] as Severity[]).map((s) => (
          <div key={s} className="card min-w-0 p-3 sm:p-4">
            <p className="label">{SEV_LABEL[s]}</p>
            <p className={cx('tnum text-2xl font-semibold tracking-tight', s === 'critical' && counts[s] > 0 && 'text-bad', s === 'warning' && counts[s] > 0 && 'text-warn')}>{counts[s]}</p>
          </div>
        ))}
      </div>
      <InfoNote>
        <span className="inline-flex gap-2">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
          Findings are automatic consistency checks on what you recorded. They are prompts to double-check, not proof of fraud or mistakes.
        </span>
      </InfoNote>
      <div className="my-3 flex items-center gap-2">
        <label htmlFor="f-status" className="text-sm text-muted">Show</label>
        <Select id="f-status" className="!w-auto" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="outstanding">Outstanding</option>
          <option value="open">Open</option>
          <option value="reviewed">Reviewed</option>
          <option value="resolved">Resolved</option>
          <option value="dismissed">Dismissed</option>
          <option value="all">All</option>
        </Select>
      </div>
      {shown.length === 0 ? (
        <Card>
          <EmptyState icon={<ShieldCheck className="size-8 text-ok" />} title={filter === 'outstanding' ? 'Nothing needs your attention' : 'No findings with this status'}>
            {filter === 'outstanding' && 'Reconcile your accounts regularly to confirm your records match your real balances.'}
          </EmptyState>
        </Card>
      ) : (
        <ul className="space-y-3">
          {shown.map((f) => (
            <FindingCard key={f.id} finding={f} onReconcile={onReconcile} />
          ))}
        </ul>
      )}
    </>
  );
}

function FindingCard({ finding: f, onReconcile }: { finding: ReviewedFinding; onReconcile: () => void }) {
  const service = useService();
  const snap = useLedger();
  const { accountsById } = useDerived();
  const editor = useEditor();
  const toast = useToast();
  const fmt = useFormat();
  const [noteFor, setNoteFor] = useState<FindingStatus | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const account = f.accountId ? accountsById.get(f.accountId) : undefined;
  const recon = f.reconciliationId ? snap.reconciliations.find((r) => r.id === f.reconciliationId) : undefined;
  const rec = f.type === 'missed_recurring' ? snap.recurring.find((r) => r.id === f.facts?.recurringId) : undefined;

  const setStatus = async (status: FindingStatus, withNote?: string) => {
    setBusy(true);
    try {
      if (f.type === 'unresolved_discrepancy' && recon && status === 'resolved') await service.resolveReconciliation(recon, withNote || 'Marked resolved');
      await service.setFindingStatus(f, status, f.state, withNote);
      toast.success(`Marked as ${status}`);
      setNoteFor(null);
      setNote('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not update');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="card animate-enter p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={SEV_TONE[f.severity]}>{SEV_LABEL[f.severity]}</Badge>
        <span className="label">{FINDING_LABELS[f.type]}</span>
        <span className="flex-1" />
        <Badge tone={f.status === 'resolved' ? 'ok' : f.status === 'dismissed' ? 'neutral' : f.status === 'reviewed' ? 'blue' : 'warn'}>{f.status}</Badge>
      </div>
      <h3 className="mt-2 font-semibold">{f.title}</h3>
      <p className="mt-1 text-sm text-muted">{f.explanation}</p>
      {f.facts?.differenceMinor !== undefined && (
        <p className="mt-2 text-sm">
          Difference: <strong className="tnum">{fmt.money(Number(f.facts.differenceMinor), String(f.facts.currency))}</strong> (actual − recorded)
        </p>
      )}
      {f.facts?.lowestMinor !== undefined && (
        <p className="mt-2 text-sm">
          Lowest balance: <strong className="tnum text-bad">{fmt.money(Number(f.facts.lowestMinor), String(f.facts.currency))}</strong>
        </p>
      )}
      <p className="mt-2 text-sm">
        <strong>Recommended:</strong> {f.recommendedAction}
      </p>
      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {account && <div><dt className="inline">Account: </dt><dd className="inline">{account.name}</dd></div>}
        <div><dt className="inline">Detected: </dt><dd className="inline">{f.detectedAt ? fmt.dateTime(f.detectedAt) : 'just now'}</dd></div>
        {f.state?.note && <div><dt className="inline">Note: </dt><dd className="inline">{f.state.note}</dd></div>}
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        {f.relatedTransactionIds.length > 0 && (
          <Link className="btn btn-sm btn-secondary" to={`/transactions?ids=${f.relatedTransactionIds.slice(0, 200).join(',')}`}>
            <Eye className="size-3.5" aria-hidden /> View {f.relatedTransactionIds.length} transaction{f.relatedTransactionIds.length === 1 ? '' : 's'}
          </Link>
        )}
        {f.type === 'unresolved_discrepancy' && (
          <Button size="sm" icon={<Scale className="size-3.5" />} onClick={onReconcile}>Reconcile again</Button>
        )}
        {rec && f.facts?.date && (f.status === 'open' || f.status === 'reviewed') && (
          <>
            <Button
              size="sm"
              onClick={() =>
                editor.open({
                  draft: {
                    type: rec.kind,
                    amountMinor: rec.amountMinor,
                    accountId: rec.accountId,
                    categoryId: rec.categoryId,
                    merchant: rec.merchant,
                    description: rec.name,
                    recurringId: rec.id,
                    recurringDate: String(f.facts!.date),
                    occurredAt: fromLocalInputValue(`${String(f.facts!.date)}T12:00`, fmt.timeZone) ?? undefined,
                  },
                })
              }
            >
              It was paid: record it
            </Button>
            <Button size="sm" onClick={() => void service.skipOccurrence(rec, String(f.facts!.date)).then(() => toast.success('Occurrence skipped'))}>
              It didn’t happen: skip
            </Button>
          </>
        )}
        <span className="flex-1" />
        {f.status === 'open' && <Button size="sm" variant="ghost" icon={<Eye className="size-3.5" />} disabled={busy} onClick={() => void setStatus('reviewed')}>Mark reviewed</Button>}
        {(f.status === 'open' || f.status === 'reviewed') && (
          <>
            <Button size="sm" variant="ghost" icon={<CheckCircle2 className="size-3.5" />} disabled={busy} onClick={() => setNoteFor('resolved')}>Resolve</Button>
            <Button size="sm" variant="ghost" icon={<XCircle className="size-3.5" />} disabled={busy} onClick={() => setNoteFor('dismissed')}>Dismiss</Button>
          </>
        )}
        {(f.status === 'resolved' || f.status === 'dismissed') && (
          <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3.5" />} disabled={busy} onClick={() => void setStatus('open')}>Reopen</Button>
        )}
      </div>
      <Modal
        open={!!noteFor}
        onClose={() => setNoteFor(null)}
        title={noteFor === 'resolved' ? 'Resolve finding' : 'Dismiss finding'}
        size="sm"
        footer={
          <>
            <Button onClick={() => setNoteFor(null)}>Cancel</Button>
            <Button variant="primary" loading={busy} onClick={() => noteFor && void setStatus(noteFor, note.trim() || undefined)}>
              {noteFor === 'resolved' ? 'Resolve' : 'Dismiss'}
            </Button>
          </>
        }
      >
        <Field label="Note (optional)" htmlFor={`note-${f.id}`} hint={noteFor === 'resolved' ? 'What did you find or change?' : 'Why is this not a problem?'}>
          <Textarea id={`note-${f.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
        </Field>
        {f.type === 'unresolved_discrepancy' && noteFor === 'resolved' && (
          <p className="mt-3 text-xs text-muted">Resolving keeps the discrepancy on record with your note. No transactions are created.</p>
        )}
      </Modal>
    </li>
  );
}

// ---------------------------------------------------------------- Reconcile
function Reconcile({ initialAccount }: { initialAccount: string }) {
  const snap = useLedger();
  const settings = useSettings();
  const service = useService();
  const editor = useEditor();
  const toast = useToast();
  const fmt = useFormat();
  const { activeAccounts, accountsById } = useDerived();
  const [accountId, setAccountId] = useState(initialAccount && accountsById.has(initialAccount) ? initialAccount : (activeAccounts[0]?.id ?? ''));
  const [asOf, setAsOf] = useState(toLocalInputValue(new Date(), settings.timeZone));
  const [actual, setActual] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Reconciliation | null>(null);
  const account = accountsById.get(accountId);
  const asOfIso = fromLocalInputValue(asOf, settings.timeZone);
  const breakdown = useMemo(() => (account && asOfIso ? computeBreakdown(account, snap.transactions, new Date(asOfIso)) : null), [account, asOfIso, snap.transactions]);
  const parsed = account && actual ? parseMoney(actual, account.currency, { allowNegative: true }) : null;
  const diff = breakdown && parsed?.ok ? parsed.minor - breakdown.expectedMinor : null;
  const history = snap.reconciliations.filter((r) => r.accountId === accountId);
  const m = (v: number) => fmt.money(v, account?.currency);

  if (!activeAccounts.length) return <Card><EmptyState title="Create an account first" /></Card>;

  const save = async () => {
    if (!account || !asOfIso) return setError('Choose an account and a valid date and time.');
    if (!parsed?.ok) return setError(parsed?.error ?? 'Enter the actual balance shown by your bank, wallet or cash count.');
    if (Date.parse(asOfIso) > Date.now() + 60_000) return setError('The reconciliation time cannot be in the future.');
    setBusy(true);
    setError(null);
    try {
      const r = await service.reconcileAccount(account, snap.transactions, asOfIso, parsed.minor, note.trim() || undefined);
      setResult(r);
      setActual('');
      setNote('');
      toast.success(r.status === 'matched' ? 'Balances match' : 'Discrepancy recorded in the Audit Centre');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const line = (label: string, value: number, sign: '+' | '−' | '' = '') => (
    <div className="flex justify-between py-1">
      <dt className="text-muted">{label}</dt>
      <dd className="tnum">{sign}{m(value)}</dd>
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card title="Reconcile an account" id="rc-form">
        <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Field label="Account" htmlFor="rc-account">
            <Select id="rc-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
            </Select>
          </Field>
          <Field label="Balance checked at" htmlFor="rc-asof" hint="Transactions up to and including this moment are counted.">
            <Input id="rc-asof" type="datetime-local" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </Field>
          <Field label={`Actual balance (${account?.currency ?? ''})`} htmlFor="rc-actual" hint="From your banking app, wallet or a cash count. Negative is allowed.">
            <Input id="rc-actual" inputMode="decimal" className="tnum text-lg" value={actual} onChange={(e) => setActual(e.target.value)} placeholder="0.00" autoComplete="off" />
          </Field>
          <Field label="Note (optional)" htmlFor="rc-note">
            <Input id="rc-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Checked SCB app" />
          </Field>
          {error && <ErrorNote>{error}</ErrorNote>}
          <Button type="submit" variant="primary" loading={busy} icon={<Scale className="size-4" />}>Save reconciliation</Button>
        </form>
      </Card>

      <Card title="Calculation" id="rc-calc">
        {breakdown && account ? (
          <>
            <dl className="divide-y divide-rule text-sm">
              {line('Opening balance', breakdown.openingBalanceMinor)}
              {line('Income', breakdown.incomeMinor, '+')}
              {line('Expenses', breakdown.expenseMinor, '−')}
              {line('Transfers received', breakdown.transfersInMinor, '+')}
              {line('Transfers sent', breakdown.transfersOutMinor, '−')}
              {line('Refunds', breakdown.refundsMinor, '+')}
              {line('Balance adjustments', breakdown.adjustmentsMinor)}
              <div className="flex justify-between py-1.5 font-semibold"><dt>Expected closing balance</dt><dd className="tnum">{m(breakdown.expectedMinor)}</dd></div>
              <div className="flex justify-between py-1.5"><dt>Actual closing balance</dt><dd className="tnum">{parsed?.ok ? m(parsed.minor) : '—'}</dd></div>
              <div className={cx('flex justify-between py-1.5 font-semibold', diff === 0 && 'text-ok', diff !== null && diff !== 0 && 'text-bad')}>
                <dt>Difference</dt>
                <dd className="tnum">{diff === null ? '—' : fmt.money(diff, account.currency, { sign: true })}</dd>
              </div>
            </dl>
            <p className="mt-2 text-xs text-muted">Based on {breakdown.transactionCount} transactions since {fmt.date(account.openingDate)}.</p>
            {result && result.accountId === account.id && (
              <div className={cx('mt-4 rounded-[10px] p-3 text-sm', result.status === 'matched' ? 'bg-ok-wash text-ok' : 'bg-bad-wash text-bad')} role="status">
                {result.status === 'matched' ? (
                  <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="size-4" /> Reconciled: your records match the actual balance.</p>
                ) : (
                  <>
                    <p className="font-medium">Discrepancy of {fmt.money(result.differenceMinor, account.currency, { sign: true })} recorded.</p>
                    <p className="mt-1 text-ink">
                      {result.differenceMinor > 0 ? 'You have more money than recorded: income or a refund may be missing, or an expense was recorded twice.' : 'You have less money than recorded: an expense or fee may be missing, or income was recorded twice.'}{' '}
                      Look for missing or duplicate entries first. Nothing has been changed automatically.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Link className="btn btn-sm btn-secondary" to={`/transactions?account=${account.id}`}>Review transactions</Link>
                      <Button
                        size="sm"
                        onClick={() =>
                          editor.open({
                            draft: { type: 'adjustment', accountId: account.id, amountMinor: result.differenceMinor, occurredAt: result.asOf, description: 'Reconciliation adjustment (unexplained difference)' },
                          })
                        }
                      >
                        Record an explicit adjustment…
                      </Button>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        ) : (
          <EmptyState title="Choose an account" />
        )}
      </Card>

      <Card title="Reconciliation history" id="rc-history" className="lg:col-span-2" bodyClassName="p-0">
        {history.length === 0 ? (
          <EmptyState title="Not reconciled yet">Reconcile after checking your banking app or counting cash.</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr><th>Checked at</th><th className="text-right">Expected</th><th className="text-right">Actual</th><th className="text-right">Difference</th><th>Status</th><th>Note</th></tr>
              </thead>
              <tbody>
                {history.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">{fmt.dateTime(r.asOf)}</td>
                    <td className="num">{fmt.money(r.breakdown.expectedMinor, r.currency)}</td>
                    <td className="num">{fmt.money(r.actualMinor, r.currency)}</td>
                    <td className={cx('num', r.differenceMinor !== 0 && 'text-bad')}>{fmt.money(r.differenceMinor, r.currency, { sign: true })}</td>
                    <td><Badge tone={r.status === 'matched' ? 'ok' : r.status === 'resolved' ? 'blue' : 'bad'}>{r.status}</Badge></td>
                    <td className="max-w-xs truncate text-muted" title={r.note}>{r.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ History
const KIND_LABELS: Record<string, string> = {
  'transaction.create': 'Transaction created',
  'transaction.update': 'Transaction edited',
  'transaction.delete': 'Transaction deleted',
  'account.create': 'Account created',
  'account.update': 'Account changed',
  'account.delete': 'Account deleted',
  'reconciliation.create': 'Reconciliation',
  'reconciliation.update': 'Reconciliation updated',
  'finding.update': 'Finding reviewed',
  'data.import': 'Import',
  'data.restore': 'Backup restored',
  'data.reset': 'Data reset',
};

function History() {
  const snap = useLedger();
  const { store, mode } = useStoreContext();
  const fmt = useFormat();
  const [kind, setKind] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const entries = snap.auditLog.filter((e) => !kind || e.kind.startsWith(kind));
  const pretty = (s?: string) => {
    if (!s) return null;
    try {
      return JSON.stringify(JSON.parse(s), null, 2);
    } catch {
      return s;
    }
  };
  return (
    <>
      <InfoNote tone="warn">
        This history is recorded by the app {mode === 'cloud' ? 'in your cloud ledger' : 'on this device'}. It helps you trace changes, but it is <strong>not an independently verified or tamper-proof accounting record</strong>: anyone with access to your account or browser data could alter or delete it.
      </InfoNote>
      <div className="my-3 flex flex-wrap items-center gap-2">
        <label htmlFor="h-kind" className="text-sm text-muted">Show</label>
        <Select id="h-kind" className="!w-auto" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All changes</option>
          <option value="transaction.">Transactions</option>
          <option value="account.">Accounts</option>
          <option value="reconciliation.">Reconciliations</option>
          <option value="finding.">Finding reviews</option>
          <option value="data.">Imports and restores</option>
        </Select>
        <span className="flex-1" />
        <Button
          size="sm"
          icon={<Download className="size-3.5" />}
          loading={exporting}
          onClick={async () => {
            setExporting(true);
            try {
              const all = (await store.exportAll()).auditLog.sort((a, b) => (a.at < b.at ? 1 : -1));
              downloadText(`foundyledger-audit-log-${fmt.today()}.csv`, toCsv(['at', 'kind', 'entity_id', 'summary', 'before', 'after'], all.map((e) => [e.at, e.kind, e.entityId, e.summary, e.before, e.after])), 'text/csv');
            } finally {
              setExporting(false);
            }
          }}
        >
          Export full log
        </Button>
      </div>
      <Card bodyClassName="p-0">
        {entries.length === 0 ? (
          <EmptyState title="No changes recorded yet" />
        ) : (
          <ul className="divide-y divide-rule">
            {entries.map((e) => (
              <li key={e.id}>
                <button type="button" className="flex w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-surface-2" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id} disabled={!e.before && !e.after}>
                  <span className="w-36 shrink-0 text-xs text-muted">{fmt.dateTime(e.at)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="label block">{KIND_LABELS[e.kind] ?? e.kind}</span>
                    <span className="block text-sm">{e.summary}</span>
                  </span>
                  {(e.before || e.after) && <ChevronDown className={cx('size-4 text-muted transition-transform', open === e.id && 'rotate-180')} aria-hidden />}
                </button>
                {open === e.id && (
                  <div className="grid gap-2 px-4 pb-3 sm:grid-cols-2">
                    {e.before && (
                      <div>
                        <p className="label mb-1">Before</p>
                        <pre className="max-h-64 overflow-auto rounded-[10px] bg-surface-2 p-2 text-xs">{pretty(e.before)}</pre>
                      </div>
                    )}
                    {e.after && (
                      <div>
                        <p className="label mb-1">After</p>
                        <pre className="max-h-64 overflow-auto rounded-[10px] bg-surface-2 p-2 text-xs">{pretty(e.after)}</pre>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {snap.auditLog.length >= 300 && <p className="mt-2 text-xs text-muted">Showing the latest 300 entries. Export the full log for everything.</p>}
    </>
  );
}
