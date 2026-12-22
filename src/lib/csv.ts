/** CSV parsing (RFC 4180), transaction export, and validated import with preview. */
import type { Account, Category, Transaction, TransactionType } from '../types/schemas';
import { TRANSACTION_TYPES, safeParseEntity } from '../types/schemas';
import { hash53 } from './id';
import { dayKey, fromLocalInputValue, toLocalInputValue } from './dates';
import { minorToDecimalString, parseMoney } from './money';
import { normaliseMerchant } from '../domain/analytics';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/** Quote a cell; text cells starting with a formula trigger are neutralised for spreadsheet safety. */
export function csvCell(value: string | number | undefined | null, isText = true): string {
  let s = value === undefined || value === null ? '' : String(value);
  if (isText && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: (string | number | undefined | null)[][], numericColumns: number[] = []): string {
  const num = new Set(numericColumns);
  return [header.map((h) => csvCell(h)).join(','), ...rows.map((r) => r.map((v, i) => csvCell(v, !num.has(i))).join(','))].join('\r\n');
}

export const TX_CSV_HEADER = ['date', 'time', 'type', 'amount', 'currency', 'account', 'to_account', 'to_amount', 'category', 'merchant', 'description', 'notes', 'tags', 'id'];

export function transactionsToCsv(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  categories: readonly Category[],
  timeZone: string,
): string {
  const acct = new Map(accounts.map((a) => [a.id, a]));
  const cat = new Map(categories.map((c) => [c.id, c.name]));
  const rows = txs.map((t) => {
    const a = acct.get(t.accountId);
    const to = t.toAccountId ? acct.get(t.toAccountId) : undefined;
    const cur = a?.currency ?? 'THB';
    const local = toLocalInputValue(t.occurredAt, timeZone);
    return [
      dayKey(t.occurredAt, timeZone),
      local.slice(11, 16),
      t.type,
      minorToDecimalString(t.amountMinor, cur),
      cur,
      a?.name ?? t.accountId,
      to?.name ?? '',
      t.toAmountMinor !== undefined && to ? minorToDecimalString(t.toAmountMinor, to.currency) : '',
      t.categoryId ? (cat.get(t.categoryId) ?? '') : '',
      t.merchant ?? '',
      t.description ?? '',
      t.notes ?? '',
      t.tags.join(';'),
      t.id,
    ];
  });
  return toCsv(TX_CSV_HEADER, rows, [3, 7]);
}

// ------------------------------------------------------------------ Import
export interface ImportRow {
  line: number;
  /** `possible` looks like an entry already in the ledger; it is imported only if the user includes it. */
  status: 'ok' | 'possible' | 'duplicate' | 'error';
  messages: string[];
  tx?: Transaction;
}

export interface ImportPreview {
  rows: ImportRow[];
  ok: Transaction[];
  duplicates: number;
  possible: number;
  errors: number;
  missingColumns: string[];
}

const HEADER_ALIASES: Record<string, string> = {
  date: 'date',
  'transaction date': 'date',
  time: 'time',
  type: 'type',
  amount: 'amount',
  account: 'account',
  'to account': 'to_account',
  to_account: 'to_account',
  to_amount: 'to_amount',
  category: 'category',
  merchant: 'merchant',
  payee: 'merchant',
  source: 'merchant',
  description: 'description',
  memo: 'description',
  notes: 'notes',
  tags: 'tags',
};

function parseDateCell(date: string, time: string, timeZone: string): string | null {
  const d = date.trim();
  let ymd: string | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(d))) {
    ymd = `${m[1]}-${m[2]}-${m[3]}`;
    if (m[4] && !time) time = `${m[4]}:${m[5]}`;
  } else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(d))) {
    ymd = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`; // DD/MM/YYYY
  }
  if (!ymd) return null;
  const [y, mo, da] = ymd.split('-').map(Number);
  const probe = new Date(Date.UTC(y!, mo! - 1, da!));
  if (probe.getUTCMonth() !== mo! - 1 || probe.getUTCDate() !== da) return null;
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  const hhmm = t ? `${t[1]!.padStart(2, '0')}:${t[2]}` : '12:00';
  return fromLocalInputValue(`${ymd}T${hhmm}`, timeZone);
}

/** Same shop under slightly different names ("SUKIYA" / "Sukiya Siam Square"). A blank name cannot rule it out. */
export function similarMerchant(a: string | undefined, b: string | undefined): boolean {
  const norm = (s: string | undefined) => normaliseMerchant(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  const x = norm(a);
  const y = norm(b);
  if (!x || !y || x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length >= 3 && long.includes(short)) return true;
  const words = new Set(x.split(' ').filter((w) => w.length >= 4 && !/^\d+$/.test(w)));
  return y.split(' ').some((w) => words.has(w));
}

/**
 * Stable id for an imported row. `occurrence` is the row's position among identical rows in the same
 * file (0, 1, …): two genuine identical purchases in one statement (a BTS round trip) stay separate,
 * while re-importing the same file reproduces the same fingerprints and is skipped.
 */
export function importFingerprint(
  fields: { accountId: string; occurredAt: string; type: string; amountMinor: number; merchant?: string; description?: string; toAccountId?: string },
  occurrence = 0,
): string {
  const key = [fields.accountId, fields.occurredAt, fields.type, fields.amountMinor, fields.toAccountId ?? '', (fields.merchant ?? '').trim().toLowerCase(), (fields.description ?? '').trim().toLowerCase()].join('|');
  return hash53(occurrence === 0 ? key : `${key}#${occurrence}`);
}

export function previewImport(
  text: string,
  ctx: {
    accounts: readonly Account[];
    categories: readonly Category[];
    existing: readonly Transaction[];
    defaultAccountId: string;
    timeZone: string;
    suggestCategory?: (merchant: string | undefined, kind: 'expense' | 'income') => string | undefined;
  },
): ImportPreview {
  const table = parseCsv(text);
  const header = (table[0] ?? []).map((h) => HEADER_ALIASES[h.trim().toLowerCase()] ?? h.trim().toLowerCase());
  const missingColumns = ['date', 'amount'].filter((c) => !header.includes(c));
  const preview: ImportPreview = { rows: [], ok: [], duplicates: 0, possible: 0, errors: 0, missingColumns };
  if (missingColumns.length) return preview;
  const col = (row: string[], name: string) => {
    const i = header.indexOf(name);
    return i >= 0 ? (row[i] ?? '').trim() : '';
  };
  const byName = new Map(ctx.accounts.map((a) => [a.name.trim().toLowerCase(), a]));
  const byId = new Map(ctx.accounts.map((a) => [a.id, a]));
  const catByName = new Map(ctx.categories.filter((c) => !c.archived).map((c) => [`${c.kind}:${c.name.trim().toLowerCase()}`, c]));
  const seenFingerprints = new Set(ctx.existing.map((t) => t.importFingerprint).filter(Boolean) as string[]);
  const existingIds = new Set(ctx.existing.map((t) => t.id));
  const nowIso = new Date().toISOString();
  // Entries typed by hand carry no fingerprint. Each can explain only one row of the file.
  const manualKey = (t: Pick<Transaction, 'accountId' | 'type' | 'amountMinor' | 'toAccountId' | 'occurredAt'>) =>
    [dayKey(t.occurredAt, ctx.timeZone), t.accountId, t.type, t.amountMinor, t.toAccountId ?? ''].join('|');
  const manual = new Map<string, Transaction[]>();
  for (const t of ctx.existing) {
    if (t.importFingerprint) continue;
    const k = manualKey(t);
    manual.set(k, [...(manual.get(k) ?? []), t]);
  }
  const occurrences = new Map<string, number>();

  table.slice(1).forEach((row, idx) => {
    const line = idx + 2;
    const messages: string[] = [];
    const accountName = col(row, 'account');
    const account = accountName ? byName.get(accountName.toLowerCase()) : byId.get(ctx.defaultAccountId);
    if (!account) messages.push(accountName ? `Unknown account “${accountName}”` : 'No account selected');
    const occurredAt = parseDateCell(col(row, 'date'), col(row, 'time'), ctx.timeZone);
    if (!occurredAt) messages.push('Date must be YYYY-MM-DD or DD/MM/YYYY');
    const currency = account?.currency ?? 'THB';
    const rowCurrency = col(row, 'currency').toUpperCase();
    if (account && rowCurrency && rowCurrency !== currency) messages.push(`Row is in ${rowCurrency} but “${account.name}” is in ${currency}`);
    const parsed = parseMoney(col(row, 'amount'), currency, { allowNegative: true });
    let type = col(row, 'type').toLowerCase() as TransactionType | '';
    let amountMinor = 0;
    if (!parsed.ok) messages.push(`Amount: ${parsed.error}`);
    else {
      amountMinor = parsed.minor;
      if (!type) type = amountMinor < 0 ? 'expense' : 'income';
      if (type !== 'adjustment') amountMinor = Math.abs(amountMinor);
      if (amountMinor === 0) messages.push('Amount cannot be zero');
    }
    if (type && !(TRANSACTION_TYPES as readonly string[]).includes(type)) messages.push(`Unknown type “${type}”`);
    let toAccountId: string | undefined;
    let toAmountMinor: number | undefined;
    if (type === 'transfer') {
      const to = byName.get(col(row, 'to_account').toLowerCase());
      if (!to) messages.push('Transfers need a valid to_account');
      else {
        toAccountId = to.id;
        if (to.currency !== currency) {
          const ta = parseMoney(col(row, 'to_amount'), to.currency);
          if (!ta.ok) messages.push('Cross-currency transfers need to_amount');
          else toAmountMinor = ta.minor;
        }
      }
    }
    const merchant = col(row, 'merchant') || undefined;
    let categoryId: string | undefined;
    const catName = col(row, 'category');
    if ((type === 'expense' || type === 'income' || type === 'refund') && catName) {
      const kind = type === 'income' ? 'income' : 'expense';
      categoryId = catByName.get(`${kind}:${catName.toLowerCase()}`)?.id;
      if (!categoryId) messages.push(`Unknown ${kind} category “${catName}” (left uncategorised)`);
    } else if ((type === 'expense' || type === 'income') && ctx.suggestCategory) {
      categoryId = ctx.suggestCategory(merchant, type);
    }
    const blocking = messages.filter((m) => !m.includes('left uncategorised'));
    if (blocking.length || !account || !occurredAt || !type) {
      preview.rows.push({ line, status: 'error', messages });
      preview.errors++;
      return;
    }
    const description = col(row, 'description') || undefined;
    const fields = { accountId: account.id, occurredAt, type, amountMinor, merchant, description, toAccountId };
    const baseKey = importFingerprint(fields);
    const occurrence = occurrences.get(baseKey) ?? 0;
    occurrences.set(baseKey, occurrence + 1);
    const fp = importFingerprint(fields, occurrence);
    const id = `imp-${fp}`;
    // The id column of our own export identifies a record that is still here.
    if (seenFingerprints.has(fp) || existingIds.has(id) || existingIds.has(col(row, 'id'))) {
      preview.rows.push({ line, status: 'duplicate', messages: ['Already imported (identical row)'] });
      preview.duplicates++;
      return;
    }
    const candidate = {
      id,
      createdAt: nowIso,
      updatedAt: nowIso,
      rev: 1,
      type,
      amountMinor,
      accountId: account.id,
      toAccountId,
      toAmountMinor,
      categoryId,
      merchant,
      description,
      notes: col(row, 'notes') || undefined,
      tags: col(row, 'tags')
        .split(/[;|]/)
        .map((s) => s.trim())
        .filter(Boolean),
      occurredAt,
      importFingerprint: fp,
    };
    const r = safeParseEntity('transactions', JSON.parse(JSON.stringify(candidate)));
    if (!r.ok) {
      preview.rows.push({ line, status: 'error', messages: [r.error] });
      preview.errors++;
      return;
    }
    seenFingerprints.add(fp);
    if (occurrence > 0) messages.push('Identical to an earlier row in this file; imported as a separate transaction');
    const candidates = manual.get(manualKey(r.value));
    const match = candidates?.findIndex((t) => similarMerchant(t.merchant || t.description, merchant || description)) ?? -1;
    if (candidates && match >= 0) {
      const [found] = candidates.splice(match, 1);
      messages.push(`Looks like “${found!.merchant || found!.description || found!.type}”, already entered on this date`);
      preview.rows.push({ line, status: 'possible', messages, tx: r.value });
      preview.possible++;
      return;
    }
    preview.rows.push({ line, status: 'ok', messages, tx: r.value });
    preview.ok.push(r.value);
  });
  return preview;
}
