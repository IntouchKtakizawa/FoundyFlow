/**
 * Drill from a chart into Transactions. Everything travels in the URL, so the
 * list matches the figure clicked without changing the shared date range.
 */
import { useNavigate } from 'react-router';
import { UNCATEGORISED } from '../../domain/analytics';

/** What analytics counts: spending is expenses net of refunds; transfers and adjustments never count. */
const SPENDING = 'expense,refund';
const FLOWS = 'income,expense,refund';

export function useDrill() {
  const navigate = useNavigate();
  const go = (query: Record<string, string | undefined>) => {
    const params = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1]));
    void navigate(`/transactions?${params}`);
  };
  const categoryParam = (key?: string) => (key === UNCATEGORISED ? '__none__' : key);
  return {
    /** A month bar counts income as well as spending, also within one category. */
    month(row: { from: string; to: string }, account: string | undefined, category: string | undefined, currency: string) {
      go({ counted: '1', from: row.from, to: row.to, type: FLOWS, account, category: categoryParam(category), currency });
    },
    category(key: string, account: string | undefined, currency: string) {
      go({ counted: '1', category: categoryParam(key), type: SPENDING, account, currency });
    },
  };
}
