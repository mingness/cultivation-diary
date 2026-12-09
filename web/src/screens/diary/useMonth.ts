import { useSearchParams } from 'react-router';
import { beijingMonth, parseMonth } from '../../lib/dates.js';

/**
 * The month a list shows, kept in the address so going back returns to the same month. Other filters in the
 * address stay as they are.
 */
export function useMonthParam(): [string, (month: string) => void] {
  const [params, setParams] = useSearchParams();
  const month = parseMonth(params.get('month')) ?? beijingMonth(new Date());
  return [
    month,
    (next) =>
      setParams(
        (prev) => {
          const values = new URLSearchParams(prev);
          values.set('month', next);
          return values;
        },
        { replace: true },
      ),
  ];
}
