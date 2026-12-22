/** Prefills for the editor: duplicating an entry and applying a template. */
import type { Account, Category, Template, Transaction } from '../../types/schemas';

/** A new, unsaved copy dated now. Import and schedule links are not carried over. */
export function duplicateDraft(tx: Transaction, now = new Date()): Partial<Transaction> {
  const copy: Partial<Transaction> = { ...tx, occurredAt: now.toISOString() };
  delete copy.id;
  delete copy.createdAt;
  delete copy.updatedAt;
  delete copy.rev;
  delete copy.importFingerprint;
  delete copy.recurringId;
  delete copy.recurringDate;
  return copy;
}

/**
 * Template values that are still usable. A missing or archived account drops the
 * amount too, because it was recorded in that account's currency.
 */
export function templateDraft(t: Template, accounts: Map<string, Account>, categories: Map<string, Category>): Partial<Transaction> {
  const live = (id: string | undefined) => (id && accounts.get(id) && !accounts.get(id)!.archived ? id : undefined);
  const accountId = live(t.accountId);
  const toAccountId = live(t.toAccountId);
  const category = t.categoryId ? categories.get(t.categoryId) : undefined;
  return {
    type: t.type,
    ...(accountId ? { accountId, ...(t.amountMinor !== undefined ? { amountMinor: t.amountMinor } : {}) } : {}),
    ...(toAccountId ? { toAccountId } : {}),
    ...(category && !category.archived ? { categoryId: category.id } : {}),
    ...(t.merchant ? { merchant: t.merchant } : {}),
    ...(t.notes ? { notes: t.notes } : {}),
  };
}
