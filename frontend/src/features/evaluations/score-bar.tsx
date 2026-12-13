import {cn} from '@/lib/cn';
import {Progress} from '@/ui/progress';
import {formatScore, scoreBand, type ScoreBand} from './metrics';

const SCORE_TONE: Record<ScoreBand, 'success' | 'warning' | 'danger'> = {strong: 'success', mixed: 'warning', weak: 'danger'};

/** A score as a number with a thin bar beside it. No score shows as N/A, never as an empty or zero bar. */
export function ScoreBar({value, label, className}: {value: number | null; label: string; className?: string}) {
  const band = scoreBand(value);
  if (value === null || !band) return <span className="text-xs text-muted">N/A</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="w-8 text-sm font-medium tabular-nums">{formatScore(value)}</span>
      <Progress value={value * 100} tone={SCORE_TONE[band.band]} label={label} className={cn('h-1 w-10', className)} />
    </span>
  );
}
