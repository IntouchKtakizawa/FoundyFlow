/**
 * Rule-based merchant categorisation. Deterministic pattern matching against
 * user-editable rules; this is not machine learning or AI.
 */
import type { Category, MerchantRule } from '../types/schemas';

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

export function ruleMatches(rule: Pick<MerchantRule, 'pattern' | 'match'>, merchant: string): boolean {
  const m = norm(merchant);
  const p = norm(rule.pattern);
  if (!m || !p) return false;
  switch (rule.match) {
    case 'exact':
      return m === p;
    case 'startsWith':
      return m.startsWith(p);
    default:
      return m.includes(p);
  }
}

const MATCH_RANK = { exact: 3, startsWith: 2, contains: 1 } as const;

/** Highest-priority active rule whose category is active, or null. */
export function matchRule(
  merchant: string | undefined,
  rules: readonly MerchantRule[],
  categories: readonly Category[],
): MerchantRule | null {
  if (!merchant) return null;
  const activeCats = new Set(categories.filter((c) => !c.archived).map((c) => c.id));
  const candidates = rules
    .filter((r) => r.active && activeCats.has(r.categoryId) && ruleMatches(r, merchant))
    .sort(
      (a, b) =>
        b.priority - a.priority ||
        MATCH_RANK[b.match] - MATCH_RANK[a.match] ||
        b.pattern.length - a.pattern.length ||
        a.id.localeCompare(b.id),
    );
  return candidates[0] ?? null;
}

export function suggestCategory(
  merchant: string | undefined,
  rules: readonly MerchantRule[],
  categories: readonly Category[],
): string | undefined {
  return matchRule(merchant, rules, categories)?.categoryId;
}
