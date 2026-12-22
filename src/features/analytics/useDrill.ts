/**
 * Drill from a chart into Transactions. The list reads `category` and `account`
 * from the URL and takes its dates from the shared range, so a month drill sets
 * that range first.
 */
import { useNavigate } from 'react-router';
import { useRange } from '../../app/AppContexts';
import { UNCATEGORISED } from '../../domain/analytics';

export function useDrill() {
  const navigate = useNavigate();
  const { setPreset, setCustom } = useRange();
  const go = (query: Record<string, string | undefined>) => {
    const params = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => !!e[1]));
    void navigate(`/transactions${params.size ? `?${params}` : ''}`);
  };
  return {
    month(row: { from: string; to: string }, account?: string, category?: string) {
      setCustom({ from: row.from, to: row.to });
      setPreset('custom');
      go({ account, category: category === UNCATEGORISED ? '__none__' : category });
    },
    category(key: string, account?: string) {
      go({ category: key === UNCATEGORISED ? '__none__' : key, account });
    },
  };
}
