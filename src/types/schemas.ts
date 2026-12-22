/**
 * Canonical data contract for FoundyFlow (formerly FoundyLedger).
 *
 * Every entity is validated with these schemas before it is written to either
 * backend (Dexie in local/demo mode, Firestore in cloud mode) and when it is
 * read back. Monetary values are always integer minor units (satang for THB).
 * Firestore security rules mirror the critical constraints server-side.
 */
import { z } from 'zod';

export const SCHEMA_VERSION = 3;

const id = z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/, 'Invalid identifier');
const isoInstant = z.string().datetime({ offset: true });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const shortText = (max: number) => z.string().trim().max(max);
/** Integer minor units, bounded to stay well inside Number.MAX_SAFE_INTEGER. */
export const MAX_MINOR = 1_000_000_000_000_00; // 1 trillion major units
export const minorAmount = z.number().int('Amounts must be whole minor units').min(-MAX_MINOR).max(MAX_MINOR);
const positiveMinor = minorAmount.refine((v) => v > 0, 'Amount must be greater than zero');
const currencyCode = z.string().regex(/^[A-Z]{3}$/, 'Use a 3-letter ISO 4217 code');
const colour = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const base = {
  id,
  createdAt: isoInstant,
  updatedAt: isoInstant,
  /** Revision counter. Every update must write stored rev + 1 (enforced by Firestore rules). */
  rev: z.number().int().min(1),
};

// ---------------------------------------------------------------- Accounts
export const ACCOUNT_TYPES = ['bank', 'cash', 'savings', 'wallet', 'other'] as const;
export const accountSchema = z.object({
  ...base,
  name: shortText(80).min(1, 'Name is required'),
  type: z.enum(ACCOUNT_TYPES),
  currency: currencyCode,
  openingBalanceMinor: minorAmount,
  /** Instant from which the opening balance applies. Earlier transactions are excluded and flagged. */
  openingDate: isoInstant,
  icon: shortText(40).default('landmark'),
  color: colour.default('#3339a9'),
  institution: shortText(40).optional(),
  notes: shortText(1000).optional(),
  archived: z.boolean().default(false),
});
export type Account = z.infer<typeof accountSchema>;

// ------------------------------------------------------------ Transactions
export const TRANSACTION_TYPES = ['income', 'expense', 'transfer', 'refund', 'adjustment'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const transactionSchema = z
  .object({
    ...base,
    type: z.enum(TRANSACTION_TYPES),
    /** Positive for income/expense/transfer/refund. Signed and non-zero for adjustments. */
    amountMinor: minorAmount,
    accountId: id,
    /** Destination for transfers. */
    toAccountId: id.optional(),
    /** Amount credited to the destination when its currency differs (explicit conversion). */
    toAmountMinor: positiveMinor.optional(),
    categoryId: id.optional(),
    merchant: shortText(120).optional(),
    description: shortText(240).optional(),
    notes: shortText(2000).optional(),
    tags: z.array(shortText(40).min(1)).max(20).default([]),
    occurredAt: isoInstant,
    /** For refunds: the original expense. */
    refundOf: id.optional(),
    /** Set when the transaction was confirmed from a recurring schedule. */
    recurringId: id.optional(),
    recurringDate: isoDate.optional(),
    /** Stable fingerprint of an imported CSV row, used for duplicate-import prevention. */
    importFingerprint: z.string().max(64).optional(),
  })
  .superRefine((tx, ctx) => {
    if (tx.type === 'adjustment') {
      if (tx.amountMinor === 0) ctx.addIssue({ code: 'custom', path: ['amountMinor'], message: 'Adjustment cannot be zero' });
    } else if (tx.amountMinor <= 0) {
      ctx.addIssue({ code: 'custom', path: ['amountMinor'], message: 'Amount must be greater than zero' });
    }
    if (tx.type === 'transfer') {
      if (!tx.toAccountId) ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Choose a destination account' });
      if (tx.toAccountId && tx.toAccountId === tx.accountId)
        ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Source and destination must differ' });
    } else if (tx.toAccountId || tx.toAmountMinor) {
      ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Only transfers have a destination' });
    }
    if (tx.refundOf && tx.type !== 'refund')
      ctx.addIssue({ code: 'custom', path: ['refundOf'], message: 'Only refunds can link to an expense' });
  });
export type Transaction = z.infer<typeof transactionSchema>;

// -------------------------------------------------------------- Categories
export const CATEGORY_KINDS = ['expense', 'income'] as const;
export const categorySchema = z.object({
  ...base,
  name: shortText(60).min(1),
  kind: z.enum(CATEGORY_KINDS),
  icon: shortText(40).default('tag'),
  color: colour.default('#5c585b'),
  archived: z.boolean().default(false),
  builtin: z.boolean().default(false),
});
export type Category = z.infer<typeof categorySchema>;

export const merchantRuleSchema = z.object({
  ...base,
  pattern: shortText(80).min(1),
  match: z.enum(['contains', 'startsWith', 'exact']).default('contains'),
  categoryId: id,
  priority: z.number().int().min(0).max(1000).default(100),
  active: z.boolean().default(true),
  builtin: z.boolean().default(false),
});
export type MerchantRule = z.infer<typeof merchantRuleSchema>;

// ------------------------------------------------------------------ Budgets
export const budgetSchema = z
  .object({
    ...base,
    name: shortText(80).min(1),
    /** Undefined = overall budget across all expense categories. */
    categoryId: id.optional(),
    currency: currencyCode,
    amountMinor: positiveMinor,
    period: z.enum(['monthly', 'custom']),
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    warnAtPercent: z.number().int().min(1).max(100).default(80),
    archived: z.boolean().default(false),
  })
  .superRefine((b, ctx) => {
    if (b.period === 'custom') {
      if (!b.startDate || !b.endDate)
        ctx.addIssue({ code: 'custom', path: ['startDate'], message: 'Custom budgets need start and end dates' });
      else if (b.endDate < b.startDate)
        ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date must be after the start date' });
    }
  });
export type Budget = z.infer<typeof budgetSchema>;

// ---------------------------------------------------------------- Recurring
export const FREQUENCIES = ['weekly', 'monthly', 'quarterly', 'annually', 'custom'] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const recurringSchema = z
  .object({
    ...base,
    name: shortText(80).min(1),
    kind: z.enum(['expense', 'income']),
    amountMinor: positiveMinor,
    accountId: id,
    categoryId: id.optional(),
    merchant: shortText(120).optional(),
    frequency: z.enum(FREQUENCIES),
    intervalDays: z.number().int().min(1).max(3650).optional(),
    startDate: isoDate,
    endDate: isoDate.optional(),
    /** Occurrence dates the user chose to skip (no transaction expected). */
    skippedDates: z.array(isoDate).max(500).default([]),
    active: z.boolean().default(true),
    notes: shortText(1000).optional(),
  })
  .superRefine((r, ctx) => {
    if (r.frequency === 'custom' && !r.intervalDays)
      ctx.addIssue({ code: 'custom', path: ['intervalDays'], message: 'Custom frequency needs an interval in days' });
  });
export type Recurring = z.infer<typeof recurringSchema>;

// ------------------------------------------------------------ Savings goals
/** Progress is recorded by hand. A goal never creates transactions or changes balances. */
export const goalSchema = z.object({
  ...base,
  name: shortText(80).min(1, 'Name is required'),
  currency: currencyCode,
  targetMinor: positiveMinor,
  savedMinor: minorAmount.min(0),
  targetDate: isoDate.optional(),
  notes: shortText(1000).optional(),
  archived: z.boolean().default(false),
});
export type Goal = z.infer<typeof goalSchema>;

// --------------------------------------------------- Transaction templates
export const TEMPLATE_TYPES = ['expense', 'income', 'transfer'] as const;
export const templateSchema = z.object({
  ...base,
  name: shortText(80).min(1, 'Name is required'),
  type: z.enum(TEMPLATE_TYPES),
  /** Left out when the amount changes each time. */
  amountMinor: positiveMinor.optional(),
  accountId: id,
  toAccountId: id.optional(),
  categoryId: id.optional(),
  merchant: shortText(120).optional(),
  notes: shortText(2000).optional(),
});
export type Template = z.infer<typeof templateSchema>;

// ---------------------------------------------------------- Reconciliation
export const reconciliationBreakdownSchema = z.object({
  openingBalanceMinor: minorAmount,
  incomeMinor: minorAmount,
  expenseMinor: minorAmount,
  transfersInMinor: minorAmount,
  transfersOutMinor: minorAmount,
  refundsMinor: minorAmount,
  adjustmentsMinor: minorAmount,
  expectedMinor: minorAmount,
  transactionCount: z.number().int().min(0),
});
export type ReconciliationBreakdown = z.infer<typeof reconciliationBreakdownSchema>;

export const reconciliationSchema = z.object({
  ...base,
  accountId: id,
  currency: currencyCode,
  asOf: isoInstant,
  actualMinor: minorAmount,
  breakdown: reconciliationBreakdownSchema,
  differenceMinor: minorAmount,
  status: z.enum(['matched', 'discrepancy', 'resolved']),
  note: shortText(1000).optional(),
  resolvedAt: isoInstant.optional(),
});
export type Reconciliation = z.infer<typeof reconciliationSchema>;

// ------------------------------------------------------------ Audit centre
export const FINDING_STATUSES = ['open', 'reviewed', 'resolved', 'dismissed'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];
/** Persisted review state for a deterministic audit finding (the finding itself is recomputed). */
export const findingStateSchema = z.object({
  ...base,
  findingType: shortText(40),
  status: z.enum(FINDING_STATUSES),
  detectedAt: isoInstant,
  note: shortText(1000).optional(),
});
export type FindingState = z.infer<typeof findingStateSchema>;

export const AUDIT_LOG_KINDS = [
  'transaction.create',
  'transaction.update',
  'transaction.delete',
  'account.create',
  'account.update',
  'account.delete',
  'reconciliation.create',
  'reconciliation.update',
  'finding.update',
  'data.import',
  'data.restore',
  'data.reset',
] as const;
export const auditLogSchema = z.object({
  id,
  at: isoInstant,
  kind: z.enum(AUDIT_LOG_KINDS),
  entityId: z.string().max(128).optional(),
  summary: shortText(300),
  /** JSON snapshots, kept as strings so the log stays schema-independent. */
  before: z.string().max(20_000).optional(),
  after: z.string().max(20_000).optional(),
});
export type AuditLogEntry = z.infer<typeof auditLogSchema>;

// ----------------------------------------------------------------- Settings
export const DATE_FORMATS = ['d MMM yyyy', 'yyyy-MM-dd', 'dd/MM/yyyy', 'MM/dd/yyyy'] as const;
export const settingsSchema = z.object({
  id: z.literal('prefs'),
  updatedAt: isoInstant,
  rev: z.number().int().min(1),
  currency: currencyCode.default('THB'),
  locale: z.string().min(2).max(20).default('en-US'),
  timeZone: z.string().min(1).max(60).default('Asia/Bangkok'),
  dateFormat: z.enum(DATE_FORMATS).default('d MMM yyyy'),
  theme: z.enum(['system', 'light', 'dark']).default('system'),
  defaultAccountId: id.optional(),
  onboardingComplete: z.boolean().default(false),
});
export type Settings = z.infer<typeof settingsSchema>;

// -------------------------------------------------------------- Collections
export const COLLECTIONS = {
  accounts: accountSchema,
  transactions: transactionSchema,
  categories: categorySchema,
  rules: merchantRuleSchema,
  budgets: budgetSchema,
  recurring: recurringSchema,
  goals: goalSchema,
  templates: templateSchema,
  reconciliations: reconciliationSchema,
  findingStates: findingStateSchema,
  auditLog: auditLogSchema,
  settings: settingsSchema,
} as const;
export type CollectionName = keyof typeof COLLECTIONS;
export type EntityOf<K extends CollectionName> = z.infer<(typeof COLLECTIONS)[K]>;
export const COLLECTION_NAMES = Object.keys(COLLECTIONS) as CollectionName[];

export function parseEntity<K extends CollectionName>(name: K, value: unknown): EntityOf<K> {
  return COLLECTIONS[name].parse(value) as EntityOf<K>;
}

export function safeParseEntity<K extends CollectionName>(
  name: K,
  value: unknown,
): { ok: true; value: EntityOf<K> } | { ok: false; error: string } {
  const r = COLLECTIONS[name].safeParse(value);
  if (r.success) return { ok: true, value: r.data as EntityOf<K> };
  return { ok: false, error: r.error.issues.map((i) => `${i.path.join('.') || name}: ${i.message}`).join('; ') };
}
