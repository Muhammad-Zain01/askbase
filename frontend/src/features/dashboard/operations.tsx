import type {Usage} from '@/lib/api/usage';
import {Tile} from '@/ui/tile';
import {usageName} from './usage-names';

const SHOWN = 5;

/** Which work took the most attempts. The bars compare with the busiest operation. */
export function BusiestOperations({data}: {data: Usage}) {
  const rows = data.operations.filter(row => row.attempts > 0).toSorted((a, b) => b.attempts - a.attempts).slice(0, SHOWN);
  if (!rows.length) return null;
  return (
    <Tile className="glow-night flex-1 bg-night text-white">
      <h2 title="Attempts per operation" className="mb-3 flex min-h-8 items-center text-base font-semibold tracking-tight">Busiest operations</h2>
      <ul aria-label="Busiest operations" className="space-y-4 text-xs">
        {rows.map(row => (
          <li key={row.label}>
            <div className="mb-1.5 flex justify-between gap-2">
              <span className="min-w-0 break-words">{usageName('operations', row.label)}</span>
              <span className="font-semibold tabular-nums">{row.attempts.toLocaleString('en-US')}<span className="sr-only"> attempts</span></span>
            </div>
            <div aria-hidden className="h-1.5 rounded-full bg-white/14">
              <div className="h-full min-w-1 rounded-full bg-white" style={{width: row.attempts / rows[0]!.attempts * 100 + '%'}} />
            </div>
          </li>
        ))}
      </ul>
    </Tile>
  );
}
