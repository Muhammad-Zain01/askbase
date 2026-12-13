import {ArrowDown, ArrowUp, Minus} from 'lucide-react';
import {cn} from '@/lib/cn';
import {TREND_LABEL, type Trend} from './comparison';

/** The direction and size of a change. `compact` drops the words from view (they stay for screen readers) to fit in a table. */
export function TrendMark({value, change, compact = false, className}: {value: Trend; change?: number | null; compact?: boolean; className?: string}) {
  const Icon = value === 'better' ? ArrowUp : value === 'worse' ? ArrowDown : Minus;
  const color = value === 'better' ? 'text-success' : value === 'worse' ? 'text-danger' : 'text-muted';
  const size = change !== null && change !== undefined && value !== 'unknown' ? `${change > 0 ? '+' : ''}${change.toFixed(2)}` : '';
  return (
    <span className={cn('inline-flex items-center gap-0.5 text-xs font-medium tabular-nums', color, className)}>
      <Icon className="size-3" aria-hidden />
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
