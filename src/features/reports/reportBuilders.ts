/**
 * Pure report builders. Each returns a format-neutral Report that the page renders
 * as tables (screen/print) and serialises to CSV. Money stays in integer minor units
 * until display; CSV writes exact decimal strings.
 */
import type { Account, Budget, Category, Recurring, Reconciliation, Transaction, AuditLogEntry } from '../../types/schemas';
import type { ReviewedFinding } from '../../domain/audit';
import { FINDING_LABELS } from '../../domain/audit';
import {
  autoGranularity,
  cashFlowSeries,
  flowTransactions,
  incomeBySource,
  largestExpenses,
  spendingByCategory,
  summariseFlows,
  type FlowSummary,
} from '../../domain/analytics';
import { accountBalance, byOccurred, runningBalances, touchesAccount } from '../../domain/ledger';
import { budgetProgress } from '../../domain/budgets';
import { dayKey, eachMonth, inRange, monthKey, previousRange, type DateRange } from '../../lib/dates';
import { minorToDecimalString, percentOf } from '../../lib/money';
import { toCsv } from '../../lib/csv';

export const REPORT_TYPES = [
  'monthly',
  'statement',
  'incomeExpense',
  'category',
  'cashflow',
  'budget',
  'reconciliation',
  'audit',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_LABELS: Record<ReportType, string> = {
  monthly: 'Monthly summary',
  statement: 'Account statement',
  incomeExpense: 'Income and expense',
  category: 'Category spending',
  cashflow: 'Cash flow',
  budget: 'Budget performance',
  reconciliation: 'Reconciliation',
  audit: 'Audit report',
};

export const REPORT_DESCRIPTIONS: Record<ReportType, string> = {
  monthly: 'Totals, categories, income sources, account changes and budgets for one month.',
  statement: 'Every transaction in one account with a running balance.',
  incomeExpense: 'All income, expenses and refunds in the period. Transfers and adjustments are excluded.',
  category: 'Net spending by category compared with the previous period.',
  cashflow: 'Income, spending and net cash flow over time.',
  budget: 'How spending compared with each budget, period by period.',
  reconciliation: 'Balance checks you recorded and their outcomes.',
  audit: 'Current audit findings and recorded changes.',
};

export type Cell = string | number | { money: number; currency: string } | { pct: number } | null;
export interface Column {
  label: string;
  numeric?: boolean;
}
export interface Section {
  heading: string;
  columns: Column[];
  rows: Cell[][];
  /** Optional total row (rendered bold). */
  total?: Cell[];
  note?: string;
  empty?: string;
}
export interface Report {
  type: ReportType;
  title: string;
  /** Label/value pairs shown under the title (period, currency, account…). */
  meta: [string, string][];
  summary?: [string, Cell][];
  sections: Section[];
  notes: string[];
}

export interface ReportContext {
  accounts: readonly Account[];
  transactions: readonly Transaction[];
  categories: readonly Category[];
  budgets: readonly Budget[];
  recurring: readonly Recurring[];
  reconciliations: readonly Reconciliation[];
  findings: readonly ReviewedFinding[];
  auditLog: readonly AuditLogEntry[];
  timeZone: string;
  now: Date;
  /** Formats a day key for display (CSV keeps ISO). */
  formatDay: (key: string) => string;
}

export interface ReportParams {
  type: ReportType;
  range: DateRange;
  rangeLabel: string;
  currency: string;
  accountId?: string;
}

const money = (minor: number, currency: string): Cell => ({ money: minor, currency });
const NOTE_FLOWS = 'Transfers between your accounts and balance adjustments are not income or spending. Refunds reduce spending.';

function summaryCells(s: FlowSummary, c: string): [string, Cell][] {
  return [
    ['Income', money(s.incomeMinor, c)],
    ['Expenses', money(s.expenseMinor, c)],
    ['Refunds', money(s.refundMinor, c)],
    ['Net spending', money(s.netSpendingMinor, c)],
    ['Net cash flow', money(s.netCashFlowMinor, c)],
  ];
}

export function buildReport(ctx: ReportContext, p: ReportParams): Report {
  const base = (title: string, extra: [string, string][] = []): Report => ({
    type: p.type,
    title,
    meta: [['Period', p.rangeLabel], ...extra],
    sections: [],
    notes: [],
  });
  const catNames = new Map(ctx.categories.map((c) => [c.id, c.name]));
  const acctById = new Map(ctx.accounts.map((a) => [a.id, a]));
  const flows = () => flowTransactions(ctx.transactions, ctx.accounts, { currency: p.currency, range: p.range });
  const cur = p.currency;

  switch (p.type) {
    case 'monthly': {
      const r = base(`${REPORT_LABELS.monthly}`, [['Currency', cur]]);
      const f = flows();
      const s = summariseFlows(f);
      r.summary = summaryCells(s, cur);
      r.sections.push(categorySection(f, ctx, cur, s.netSpendingMinor));
      r.sections.push({
        heading: 'Income by source',
        columns: [{ label: 'Source' }, { label: 'Transactions', numeric: true }, { label: `Amount (${cur})`, numeric: true }],
        rows: incomeBySource(f, ctx.categories).map((b) => [b.label, b.count, money(b.valueMinor, cur)]),
        empty: 'No income in this period.',
      });
      r.sections.push(accountChangesSection(ctx, p, cur));
      r.sections.push(budgetSection(ctx, p, cur));
      r.sections.push({
        heading: 'Largest expenses',
        columns: [{ label: 'Date' }, { label: 'Description' }, { label: 'Category' }, { label: `Amount (${cur})`, numeric: true }],
        rows: largestExpenses(f, 5).map((t) => [ctx.formatDay(dayKey(t.occurredAt, ctx.timeZone)), t.merchant || t.description || '—', catNames.get(t.categoryId ?? '') ?? 'Uncategorised', money(t.amountMinor, cur)]),
        empty: 'No expenses in this period.',
      });
      r.notes.push(NOTE_FLOWS, `Only accounts in ${cur} are included; other currencies are never converted.`);
      return r;
    }

    case 'statement': {
      const acct = p.accountId ? acctById.get(p.accountId) : undefined;
      if (!acct) return { ...base(REPORT_LABELS.statement), notes: ['Choose an account.'] };
      const c = acct.currency;
      const r = base(`${REPORT_LABELS.statement}: ${acct.name}`, [
        ['Account', `${acct.name}${acct.institution ? ` · ${acct.institution}` : ''}`],
        ['Currency', c],
      ]);
      const all = runningBalances(acct, ctx.transactions.filter((t) => touchesAccount(t, acct.id)));
      const startMs = p.range.start ? p.range.start.getTime() : -Infinity;
      const before = all.filter((x) => Date.parse(x.tx.occurredAt) < startMs);
      const opening = before.length ? before[before.length - 1]!.balanceMinor : acct.openingBalanceMinor;
      const rows = all.filter((x) => inRange(x.tx.occurredAt, p.range));
      const closing = rows.length ? rows[rows.length - 1]!.balanceMinor : opening;
      let moneyIn = 0;
      let moneyOut = 0;
      const body: Cell[][] = rows.map(({ tx, balanceMinor }) => {
        const delta = tx.type === 'transfer' ? (tx.accountId === acct.id ? -tx.amountMinor : (tx.toAmountMinor ?? tx.amountMinor)) : tx.type === 'expense' ? -tx.amountMinor : tx.amountMinor;
        if (delta >= 0) moneyIn += delta;
        else moneyOut += -delta;
        const other = tx.type === 'transfer' ? acctById.get(tx.accountId === acct.id ? (tx.toAccountId ?? '') : tx.accountId)?.name : undefined;
        const desc = tx.type === 'transfer' ? `Transfer ${tx.accountId === acct.id ? 'to' : 'from'} ${other ?? 'another account'}` : tx.merchant || tx.description || catNames.get(tx.categoryId ?? '') || '—';
        return [ctx.formatDay(dayKey(tx.occurredAt, ctx.timeZone)), desc, typeLabel(tx.type), delta >= 0 ? money(delta, c) : null, delta < 0 ? money(-delta, c) : null, money(balanceMinor, c)];
      });
      r.summary = [
        ['Opening balance', money(opening, c)],
        ['Money in', money(moneyIn, c)],
        ['Money out', money(moneyOut, c)],
        ['Closing balance', money(closing, c)],
      ];
      r.sections.push({
        heading: 'Transactions',
        columns: [{ label: 'Date' }, { label: 'Description' }, { label: 'Type' }, { label: `In (${c})`, numeric: true }, { label: `Out (${c})`, numeric: true }, { label: `Balance (${c})`, numeric: true }],
        rows: body,
        total: ['', 'Totals', '', money(moneyIn, c), money(moneyOut, c), money(closing, c)],
        empty: 'No transactions in this period.',
      });
      r.notes.push(`Balances start from the opening balance on ${ctx.formatDay(dayKey(acct.openingDate, ctx.timeZone))} and are calculated from your records, not from your bank.`);
      return r;
    }

    case 'incomeExpense': {
      const r = base(REPORT_LABELS.incomeExpense, [['Currency', cur]]);
      const f = [...flows()].sort(byOccurred);
      const s = summariseFlows(f);
      r.summary = summaryCells(s, cur);
      r.sections.push({
        heading: 'Transactions',
        columns: [{ label: 'Date' }, { label: 'Type' }, { label: 'Account' }, { label: 'Category' }, { label: 'Description' }, { label: `Amount (${cur})`, numeric: true }],
        rows: f.map((t) => [
          ctx.formatDay(dayKey(t.occurredAt, ctx.timeZone)),
          typeLabel(t.type),
          acctById.get(t.accountId)?.name ?? '—',
          catNames.get(t.categoryId ?? '') ?? 'Uncategorised',
          t.merchant || t.description || '—',
          money(t.type === 'expense' ? -t.amountMinor : t.amountMinor, cur),
        ]),
        total: ['', '', '', '', 'Net cash flow', money(s.netCashFlowMinor, cur)],
        empty: 'No income or expenses in this period.',
      });
      r.notes.push(NOTE_FLOWS, 'Expenses are shown as negative amounts.');
      return r;
    }

    case 'category': {
      const r = base(REPORT_LABELS.category, [['Currency', cur]]);
      const f = flows();
      const s = summariseFlows(f);
      r.summary = [['Net spending', money(s.netSpendingMinor, cur)]];
      const prev = p.range.start ? previousRange(p.range, ctx.timeZone) : null;
      const prevBuckets = prev ? new Map(spendingByCategory(flowTransactions(ctx.transactions, ctx.accounts, { currency: cur, range: prev }), ctx.transactions, ctx.categories).map((b) => [b.key, b.valueMinor])) : null;
      const sec = categorySection(f, ctx, cur, s.netSpendingMinor);
      if (prevBuckets) {
        sec.columns.push({ label: `Previous (${cur})`, numeric: true }, { label: 'Change', numeric: true });
        const buckets = spendingByCategory(f, ctx.transactions, ctx.categories);
        sec.rows = sec.rows.map((row, i) => {
          const b = buckets[i]!;
          const pv = prevBuckets.get(b.key) ?? 0;
          return [...row, money(pv, cur), pv ? { pct: Math.round(((b.valueMinor - pv) / Math.abs(pv)) * 1000) / 10 } : '—'];
        });
        r.meta.push(['Compared with', `${ctx.formatDay(prev!.fromKey!)} – ${ctx.formatDay(prev!.toKey)}`]);
      }
      r.notes.push(NOTE_FLOWS);
      return r;
    }

    case 'cashflow': {
      const r = base(REPORT_LABELS.cashflow, [['Currency', cur]]);
      const f = flows();
      const s = summariseFlows(f);
      r.summary = summaryCells(s, cur);
      const from = p.range.fromKey ?? (f.length ? dayKey([...f].sort(byOccurred)[0]!.occurredAt, ctx.timeZone) : p.range.toKey);
      const gran = autoGranularity(from, p.range.toKey);
      let cumulative = 0;
      r.sections.push({
        heading: `By ${gran}`,
        columns: [{ label: gran === 'month' ? 'Month' : gran === 'week' ? 'Week starting' : 'Day' }, { label: `Income (${cur})`, numeric: true }, { label: `Spending (${cur})`, numeric: true }, { label: `Net (${cur})`, numeric: true }, { label: `Cumulative (${cur})`, numeric: true }],
        rows: cashFlowSeries(f, p.range, gran, ctx.timeZone).map((pt) => {
          cumulative += pt.netMinor;
          return [gran === 'month' ? pt.key : ctx.formatDay(pt.key), money(pt.incomeMinor, cur), money(pt.spendingMinor, cur), money(pt.netMinor, cur), money(cumulative, cur)];
        }),
        total: ['Total', money(s.incomeMinor, cur), money(s.netSpendingMinor, cur), money(s.netCashFlowMinor, cur), null],
        empty: 'No income or spending in this period.',
      });
      r.notes.push(NOTE_FLOWS);
      return r;
    }

    case 'budget': {
      const r = base(REPORT_LABELS.budget, [['Currency', cur]]);
      r.sections.push(budgetSection(ctx, p, cur, true));
      r.notes.push('Monthly budgets are evaluated for each calendar month in the period. Custom budgets are shown when their dates overlap the period.');
      return r;
    }

    case 'reconciliation': {
      const r = base(REPORT_LABELS.reconciliation);
      const recs = ctx.reconciliations.filter((x) => inRange(x.asOf, p.range) && (!p.accountId || x.accountId === p.accountId)).sort((a, b) => (a.asOf < b.asOf ? -1 : 1));
      if (p.accountId) r.meta.push(['Account', acctById.get(p.accountId)?.name ?? '—']);
      r.summary = [
        ['Reconciliations', recs.length],
        ['Matched', recs.filter((x) => x.status === 'matched').length],
        ['Discrepancies open', recs.filter((x) => x.status === 'discrepancy').length],
        ['Resolved with a note', recs.filter((x) => x.status === 'resolved').length],
      ];
      r.sections.push({
        heading: 'Reconciliations',
        columns: [{ label: 'Checked' }, { label: 'Account' }, { label: 'Expected', numeric: true }, { label: 'Actual', numeric: true }, { label: 'Difference', numeric: true }, { label: 'Status' }, { label: 'Note' }],
        rows: recs.map((x) => [
          ctx.formatDay(dayKey(x.asOf, ctx.timeZone)),
          `${acctById.get(x.accountId)?.name ?? '—'} (${x.currency})`,
          money(x.breakdown.expectedMinor, x.currency),
          money(x.actualMinor, x.currency),
          money(x.differenceMinor, x.currency),
          x.status,
          x.note ?? '',
        ]),
        empty: 'No reconciliations in this period.',
      });
      r.notes.push('Difference = actual balance − balance expected from your records. Discrepancies are never corrected automatically.');
      return r;
    }

    case 'audit': {
      const r = base(REPORT_LABELS.audit);
      const fs = ctx.findings;
      const count = (pred: (f: ReviewedFinding) => boolean) => fs.filter(pred).length;
      const open = (f: ReviewedFinding) => f.status === 'open' || f.status === 'reviewed';
      r.summary = [
        ['Outstanding findings', count(open)],
        ['Critical (outstanding)', count((f) => open(f) && f.severity === 'critical')],
        ['Warnings (outstanding)', count((f) => open(f) && f.severity === 'warning')],
        ['Resolved', count((f) => f.status === 'resolved')],
        ['Dismissed', count((f) => f.status === 'dismissed')],
      ];
      const sevRank = { critical: 0, warning: 1, info: 2 } as const;
      r.sections.push({
        heading: 'Findings (current)',
        columns: [{ label: 'Severity' }, { label: 'Type' }, { label: 'Finding' }, { label: 'Status' }, { label: 'Detected' }, { label: 'Related', numeric: true }, { label: 'Recommended action' }],
        rows: [...fs]
          .sort((a, b) => sevRank[a.severity] - sevRank[b.severity])
          .map((f) => [f.severity, FINDING_LABELS[f.type], f.title, f.status, f.detectedAt ? ctx.formatDay(dayKey(f.detectedAt, ctx.timeZone)) : '—', f.relatedTransactionIds.length, f.recommendedAction]),
        empty: 'No findings.',
      });
      const log = ctx.auditLog.filter((e) => inRange(e.at, p.range));
      const byKind = new Map<string, number>();
      for (const e of log) byKind.set(e.kind, (byKind.get(e.kind) ?? 0) + 1);
      r.sections.push({
        heading: 'Recorded changes in the period',
        columns: [{ label: 'Change type' }, { label: 'Count', numeric: true }],
        rows: [...byKind.entries()].sort().map(([k, n]) => [k, n]),
        empty: 'No changes recorded in this period.',
        note: ctx.auditLog.length >= 300 ? 'Based on the latest 300 history entries loaded in the app.' : undefined,
      });
      r.notes.push(
        'Findings are automatic consistency checks on your records. They are prompts to review, not evidence of fraud or wrongdoing.',
        'The change history is recorded by the app. It is not an independently verified or tamper-proof accounting record.',
      );
      return r;
    }
  }
}

function typeLabel(t: Transaction['type']): string {
  return { income: 'Income', expense: 'Expense', transfer: 'Transfer', refund: 'Refund', adjustment: 'Adjustment' }[t];
}

function categorySection(f: readonly Transaction[], ctx: ReportContext, cur: string, total: number): Section {
  const buckets = spendingByCategory(f, ctx.transactions, ctx.categories);
  return {
    heading: 'Spending by category',
    columns: [{ label: 'Category' }, { label: 'Transactions', numeric: true }, { label: `Net spending (${cur})`, numeric: true }, { label: 'Share', numeric: true }],
    rows: buckets.map((b) => [b.label, b.count, money(b.valueMinor, cur), { pct: percentOf(b.valueMinor, total) ?? 0 }]),
    total: ['Total', null, money(total, cur), null],
    empty: 'No spending in this period.',
  };
}

function accountChangesSection(ctx: ReportContext, p: ReportParams, cur: string): Section {
  const rows: Cell[][] = [];
  const startAt = p.range.start ? new Date(p.range.start.getTime() - 1) : null;
  const endAt = new Date(p.range.end.getTime() - 1);
  for (const a of ctx.accounts) {
    if (a.currency !== cur || a.archived) continue;
    const opened = Date.parse(a.openingDate);
    const opening = startAt ? (startAt.getTime() >= opened ? accountBalance(a, ctx.transactions, startAt) : 0) : a.openingBalanceMinor;
    const closing = endAt.getTime() >= opened ? accountBalance(a, ctx.transactions, endAt) : 0;
    rows.push([a.name, money(opening, cur), money(closing, cur), money(closing - opening, cur)]);
  }
  return {
    heading: 'Account balances',
    columns: [{ label: 'Account' }, { label: `Start (${cur})`, numeric: true }, { label: `End (${cur})`, numeric: true }, { label: `Change (${cur})`, numeric: true }],
    rows,
    empty: `No active accounts in ${cur}.`,
    note: 'An account opened during the period starts from zero, so its opening balance shows as part of the change.',
  };
}

function budgetSection(ctx: ReportContext, p: ReportParams, cur: string, multiMonth = false): Section {
  const rows: Cell[][] = [];
  const nowMonth = monthKey(ctx.now, ctx.timeZone);
  const fromKey = p.range.fromKey ?? p.range.toKey;
  const months = multiMonth ? eachMonth(fromKey, p.range.toKey).slice(-24) : [p.range.toKey.slice(0, 7)];
  const offsetOf = (m: string) => (Number(m.slice(0, 4)) - Number(nowMonth.slice(0, 4))) * 12 + (Number(m.slice(5, 7)) - Number(nowMonth.slice(5, 7)));
  const catNames = new Map(ctx.categories.map((c) => [c.id, c.name]));
  for (const b of ctx.budgets) {
    if (b.currency !== cur) continue;
    const scope = b.categoryId ? (catNames.get(b.categoryId) ?? 'Category') : 'All spending';
    if (b.period === 'monthly') {
      for (const m of months) {
        const pr = budgetProgress(b, ctx.transactions, ctx.accounts, ctx.now, ctx.timeZone, offsetOf(m));
        rows.push([b.name, scope, m, money(b.amountMinor, cur), money(pr.spentMinor, cur), money(pr.remainingMinor, cur), { pct: pr.percent }, stateLabel(pr.state)]);
      }
    } else if (b.startDate && b.endDate && b.endDate >= fromKey && b.startDate <= p.range.toKey) {
      const pr = budgetProgress(b, ctx.transactions, ctx.accounts, ctx.now, ctx.timeZone);
      rows.push([b.name, scope, `${ctx.formatDay(b.startDate)} – ${ctx.formatDay(b.endDate)}`, money(b.amountMinor, cur), money(pr.spentMinor, cur), money(pr.remainingMinor, cur), { pct: pr.percent }, stateLabel(pr.state)]);
    }
  }
  return {
    heading: 'Budget performance',
    columns: [{ label: 'Budget' }, { label: 'Scope' }, { label: 'Period' }, { label: `Budget (${cur})`, numeric: true }, { label: `Spent (${cur})`, numeric: true }, { label: `Remaining (${cur})`, numeric: true }, { label: 'Used', numeric: true }, { label: 'Status' }],
    rows,
    empty: `No budgets in ${cur}.`,
  };
}

function stateLabel(s: 'ok' | 'warning' | 'over'): string {
  return s === 'over' ? 'Over budget' : s === 'warning' ? 'Approaching limit' : 'On track';
}

// ---------------------------------------------------------------- CSV
function cellCsv(c: Cell): string | number {
  if (c === null) return '';
  if (typeof c === 'object') return 'money' in c ? minorToDecimalString(c.money, c.currency) : `${c.pct}%`;
  return c;
}

/** Serialise a report to CSV: a heading block, then each section as its own table. */
export function reportToCsv(r: Report, generatedAt: string): string {
  const parts: string[] = [];
  parts.push(toCsv(['FoundyLedger report', r.title], [['Generated', generatedAt], ...r.meta]));
  if (r.summary?.length) parts.push(toCsv(['Summary', 'Value'], r.summary.map(([k, v]) => [k, cellCsv(v)]), [1]));
  for (const s of r.sections) {
    const numeric = s.columns.flatMap((c, i) => (c.numeric ? [i] : []));
    const rows = s.rows.map((row) => row.map(cellCsv));
    if (s.total) rows.push(s.total.map(cellCsv));
    parts.push(toCsv([s.heading], []) + '\r\n' + toCsv(s.columns.map((c) => c.label), rows, numeric));
  }
  if (r.notes.length) parts.push(toCsv(['Notes'], r.notes.map((n) => [n])));
  return parts.join('\r\n\r\n');
}

