import { useMemo, useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import { useAudit } from '../../app/AppContexts';
import { useDerived, useLedger, useSettings } from '../../app/StoreContext';
import { useFormat } from '../../hooks/useFormat';
import { Button, Card, Field, Input, PageHeader, Select, cx } from '../../components/ui';
import { LogoMark } from '../../components/Logo';
import { addDays, addMonths, RANGE_LABELS, RANGE_PRESETS, resolveRange, type RangePreset } from '../../lib/dates';
import { downloadText } from '../../lib/download';
import { APP_NAME, APP_VERSION, PUBLISHER } from '../../lib/version';
import { buildReport, REPORT_DESCRIPTIONS, REPORT_LABELS, REPORT_TYPES, reportToCsv, type Cell, type Report, type ReportType } from './reportBuilders';

const PRESETS = RANGE_PRESETS.filter((p) => p !== 'today');

export default function ReportsPage() {
  const snap = useLedger();
  const settings = useSettings();
  const fmt = useFormat();
  const { findings } = useAudit();
  const { activeAccounts } = useDerived();
  const today = fmt.today();
  const [type, setType] = useState<ReportType>('monthly');
  const [preset, setPreset] = useState<RangePreset>('thisMonth');
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const currencies = useMemo(() => Array.from(new Set([settings.currency, ...snap.accounts.map((a) => a.currency)])).sort(), [settings.currency, snap.accounts]);
  const [currency, setCurrency] = useState(settings.currency);
  const [accountId, setAccountId] = useState('');
  const statementAccount = accountId || activeAccounts[0]?.id || '';

  const { range, rangeLabel, rangeError } = useMemo(() => {
    const now = new Date();
    if (type === 'monthly') {
      const start = `${month}-01`;
      const end = addDays(addMonths(start, 1, 1), -1);
      const r = resolveRange('custom', now, settings.timeZone, { from: start, to: end });
      return { range: r, rangeLabel: `${fmt.dayKey(start)} – ${fmt.dayKey(end)}`, rangeError: null };
    }
    if (preset === 'custom' && (!from || !to || to < from)) {
      return { range: resolveRange('thisMonth', now, settings.timeZone), rangeLabel: '', rangeError: 'Choose a start date on or before the end date.' };
    }
    const r = resolveRange(preset, now, settings.timeZone, { from, to });
    const label = r.fromKey ? `${fmt.dayKey(r.fromKey)} – ${fmt.dayKey(r.toKey)}` : `All time to ${fmt.dayKey(r.toKey)}`;
    return { range: r, rangeLabel: preset === 'custom' ? label : `${RANGE_LABELS[preset]} (${label})`, rangeError: null };
  }, [type, month, preset, from, to, settings.timeZone, fmt]);

  const generatedAt = useMemo(() => new Date().toISOString(), [type, range, currency, accountId]); // eslint-disable-line react-hooks/exhaustive-deps
  const report = useMemo<Report | null>(() => {
    if (!snap.ready || rangeError) return null;
    return buildReport(
      {
        accounts: snap.accounts,
        transactions: snap.transactions,
        categories: snap.categories,
        budgets: snap.budgets.filter((b) => !b.archived),
        recurring: snap.recurring,
        reconciliations: snap.reconciliations,
        findings,
        auditLog: snap.auditLog,
        timeZone: settings.timeZone,
        now: new Date(),
        formatDay: fmt.dayKey,
      },
      { type, range, rangeLabel, currency, accountId: type === 'statement' ? statementAccount : accountId || undefined },
    );
  }, [snap, findings, settings.timeZone, fmt, type, range, rangeLabel, currency, accountId, statementAccount, rangeError]);

  const usesCurrency = ['monthly', 'incomeExpense', 'category', 'cashflow', 'budget'].includes(type);
  const usesAccount = type === 'statement' || type === 'reconciliation';

  return (
    <>
      <PageHeader
        title="Reports"
        description="Printable summaries of your records. Use Print to save as PDF."
        actions={
          <>
            <Button icon={<Download className="size-4" />} disabled={!report} onClick={() => report && downloadText(`foundyledger-${type}-${today}.csv`, reportToCsv(report, generatedAt), 'text/csv')}>
              Export CSV
            </Button>
            <Button variant="primary" icon={<Printer className="size-4" />} disabled={!report} onClick={() => window.print()}>
              Print / PDF
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="no-print min-w-0 space-y-4">
          <nav aria-label="Report types" className="lg:rounded-2xl lg:border lg:border-rule lg:bg-surface lg:p-1.5">
            {/* Wrapping chips on phones and tablets, a list beside the report on desktop. */}
            <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-0.5">
              {REPORT_TYPES.map((t) => (
                <li key={t}>
                  <button
                    type="button"
                    onClick={() => setType(t)}
                    aria-current={t === type ? 'true' : undefined}
                    className={cx(
                      'flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-sm transition-colors max-lg:border max-lg:border-rule max-lg:bg-surface',
                      t === type ? 'bg-wash font-semibold text-ink max-lg:!border-orange-text max-lg:!bg-wash' : 'hover:bg-surface-2',
                    )}
                  >
                    <FileText className={cx('size-4 shrink-0', t === type ? 'text-orange-text' : 'text-muted')} aria-hidden />
                    <span>{REPORT_LABELS[t]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <Card title="Options" id="rep-options">
            <div className="space-y-3">
              {type === 'monthly' ? (
                <Field label="Month" htmlFor="rep-month">
                  <Input id="rep-month" type="month" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
                </Field>
              ) : (
                <Field label="Period" htmlFor="rep-preset">
                  <Select id="rep-preset" value={preset} onChange={(e) => setPreset(e.target.value as RangePreset)}>
                    {PRESETS.map((p) => <option key={p} value={p}>{RANGE_LABELS[p]}</option>)}
                  </Select>
                </Field>
              )}
              {type !== 'monthly' && preset === 'custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="From" htmlFor="rep-from">
                    <Input id="rep-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                  </Field>
                  <Field label="To" htmlFor="rep-to">
                    <Input id="rep-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                  </Field>
                </div>
              )}
              {rangeError && <p role="alert" className="text-xs text-bad">{rangeError}</p>}
              {usesCurrency && (
                <Field label="Currency" htmlFor="rep-cur" hint="Amounts in other currencies are not converted.">
                  <Select id="rep-cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
                  </Select>
                </Field>
              )}
              {usesAccount && (
                <Field label="Account" htmlFor="rep-acct">
                  <Select id="rep-acct" value={type === 'statement' ? statementAccount : accountId} onChange={(e) => setAccountId(e.target.value)}>
                    {type === 'reconciliation' && <option value="">All accounts</option>}
                    {activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
                  </Select>
                </Field>
              )}
            </div>
          </Card>
        </div>

        <article className="card min-w-0 p-5 sm:p-7" aria-label={report?.title ?? 'Report'}>
          {!report ? (
            <p className="text-sm text-muted">{rangeError ?? 'Loading…'}</p>
          ) : (
            <ReportView report={report} generatedAt={generatedAt} />
          )}
        </article>
      </div>
    </>
  );
}

function ReportView({ report, generatedAt }: { report: Report; generatedAt: string }) {
  const fmt = useFormat();
  const render = (c: Cell) => {
    if (c === null) return '';
    if (typeof c === 'object') return 'money' in c ? fmt.money(c.money, c.currency) : `${c.pct}%`;
    return typeof c === 'number' ? c.toLocaleString() : c;
  };
  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-rule pb-4">
        <div>
          <p className="label flex items-center gap-1.5">
            <LogoMark className="size-4" />
            {APP_NAME} · {PUBLISHER}
          </p>
          <h2 className="mt-1 text-xl font-semibold">{report.title}</h2>
          <p className="mt-0.5 text-sm text-muted no-print">{REPORT_DESCRIPTIONS[report.type]}</p>
        </div>
        <dl className="text-xs">
          {report.meta.map(([k, v]) => (
            <div key={k}><dt className="inline text-muted">{k}: </dt><dd className="inline font-medium">{v}</dd></div>
          ))}
          <div><dt className="inline text-muted">Generated: </dt><dd className="inline font-medium">{fmt.dateTime(generatedAt)}</dd></div>
        </dl>
      </header>

      {report.summary && report.summary.length > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {report.summary.map(([k, v]) => (
            <div key={k} className="min-w-0 rounded-[10px] bg-surface-2 p-3 print:border print:border-rule">
              <dt className="label">{k}</dt>
              <dd className="tnum mt-1 text-base font-semibold [overflow-wrap:anywhere] sm:text-lg">{render(v)}</dd>
            </div>
          ))}
        </dl>
      )}

      {report.sections.map((s) => (
        <section key={s.heading} className="mt-6">
          <h3 className="mb-2 font-semibold">{s.heading}</h3>
          {s.rows.length === 0 ? (
            <p className="text-sm text-muted">{s.empty ?? 'Nothing to show.'}</p>
          ) : (
            <div className="overflow-x-auto print:overflow-visible">
              <table className="table [&_td]:!px-2 [&_th]:!px-2 print:text-xs">
                <thead>
                  <tr>{s.columns.map((c) => <th key={c.label} className={c.numeric ? 'text-right' : undefined}>{c.label}</th>)}</tr>
                </thead>
                <tbody>
                  {s.rows.map((row, i) => (
                    <tr key={i}>
                      {row.map((cell, j) => <td key={j} className={s.columns[j]?.numeric ? 'num' : undefined}>{render(cell)}</td>)}
                    </tr>
                  ))}
                </tbody>
                {s.total && (
                  <tfoot>
                    <tr className="font-semibold">
                      {s.total.map((cell, j) => <td key={j} className={s.columns[j]?.numeric ? 'num' : undefined}>{render(cell)}</td>)}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          {s.note && <p className="mt-1.5 text-xs text-muted">{s.note}</p>}
        </section>
      ))}

      {report.notes.length > 0 && (
        <footer className="mt-6 border-t border-rule pt-3 text-xs text-muted">
          {report.notes.map((n) => <p key={n} className="mt-1">{n}</p>)}
          <p className="mt-1">
            {APP_NAME} {APP_VERSION}. Figures are calculated from the records you entered and are not verified by any bank.
          </p>
        </footer>
      )}
    </>
  );
}
