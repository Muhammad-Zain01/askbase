import {ArrowDown, ArrowUp, Minus} from 'lucide-react';
import {TREND_LABEL, type Trend} from './comparison';

/** The direction and size of a change. `compact` drops the words from view (they stay for screen readers) to fit in a table. */
export function TrendMark({value, change, compact = false}: {value: Trend; change?: number | null; compact?: boolean}) {
  const Icon = value === 'better' ? ArrowUp : value === 'worse' ? ArrowDown : Minus;
  const color = value === 'better' ? 'text-success' : value === 'worse' ? 'text-danger' : 'text-muted';
  const size = change !== null && change !== undefined && value !== 'unknown' ? `${change > 0 ? '+' : ''}${change.toFixed(2)}` : '';
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium ${color}`}>
      <Icon className="size-3.5" aria-hidden />
      {compact ? (
        <>
          {size}
          <span className="sr-only">{TREND_LABEL[value]}</span>
        </>
      ) : (
        `${size ? `${size} · ` : ''}${TREND_LABEL[value]}`
      )}
    </span>
  );
}
