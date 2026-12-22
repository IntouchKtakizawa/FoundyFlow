/**
 * Drill from a chart into Transactions. Everything travels in the URL, so the
 * list matches the figure clicked without changing the shared date range.
 */
import { useNavigate } from 'react-router';
import { useSettings } from '../../app/StoreContext';
import { UNCATEGORISED } from '../../domain/analytics';

/** What analytics counts: spending is expenses net of refunds; transfers and adjustments never count. */
const SPENDING = 'expense,refund';
const FLOWS = 'income,expense,refund';

export function useDrill() {
  const navigate = useNavigate();
  const settings = useSettings();
  const go = (query: Record<string, string | undefined>) => {
    const params = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1]));
    void navigate(`/transactions?${params}`);
  };
  const categoryParam = (key?: string) => (key === UNCATEGORISED ? '__none__' : key);
  return {
    month(row: { from: string; to: string }, account?: string, category?: string, currency = settings.currency) {
      go({ from: row.from, to: row.to, type: category ? SPENDING : FLOWS, account, category: categoryParam(category), currency });
    },
    category(key: string, account?: string, currency = settings.currency) {
      go({ type: SPENDING, category: categoryParam(key), account, currency });
    },
  };
}
