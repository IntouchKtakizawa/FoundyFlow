/** Quick-pick data for the editor, derived from history (newest first). */
import type { Transaction } from '../../types/schemas';
import { cx } from '../../components/ui';

export interface RecentMerchant {
  merchant: string;
  categoryId?: string;
  accountId: string;
}

export function recentMerchants(txs: readonly Transaction[], type: 'expense' | 'income', limit = 8): RecentMerchant[] {
  const seen = new Map<string, RecentMerchant>();
  for (const t of newestFirst(txs)) {
    if (t.type !== type || !t.merchant) continue;
    const key = t.merchant.toLowerCase();
    if (!seen.has(key)) seen.set(key, { merchant: t.merchant, categoryId: t.categoryId, accountId: t.accountId });
    if (seen.size >= limit) break;
  }
  return [...seen.values()];
}

/** Category ids of one kind, most used in the latest 300 entries first. */
export function frequentCategoryIds(txs: readonly Transaction[], kind: 'income' | 'expense'): string[] {
  const counts = new Map<string, number>();
  for (const t of newestFirst(txs).slice(0, 300)) {
    if (t.categoryId && (t.type === 'income') === (kind === 'income')) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

function newestFirst(txs: readonly Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1));
}

export function chipClass(active: boolean): string {
  return cx('chip shrink-0 cursor-pointer !py-1 transition-colors', active ? '!border-orange bg-wash font-medium' : 'text-muted hover:bg-surface-2 hover:text-ink');
}
