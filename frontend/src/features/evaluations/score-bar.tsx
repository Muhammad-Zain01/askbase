import {Progress} from '@/ui/progress';
import {formatScore, scoreBand, type ScoreBand} from './metrics';

const TONE: Record<ScoreBand, 'success' | 'warning' | 'danger'> = {strong: 'success', mixed: 'warning', weak: 'danger'};

/** A score as a number with a bar. No score shows as N/A, never as an empty or zero bar. */
export function ScoreBar({value, label, className}: {value: number | null; label: string; className?: string}) {
  const band = scoreBand(value);
  if (value === null || !band) return <span className="text-sm text-muted">N/A</span>;
  return (
    <span className="flex items-center gap-2">
      <span className="w-9 text-sm font-medium tabular-nums">{formatScore(value)}</span>
      <Progress value={value * 100} tone={TONE[band.band]} label={label} className={className ?? 'w-16'} />
    </span>
  );
}

const TEXT: Record<ScoreBand, string> = {strong: 'text-success', mixed: 'text-warning', weak: 'text-danger'};

/** A score as a coloured number, for tables where a bar for every column would be too wide. */
export function ScoreNumber({value}: {value: number | null}) {
  const band = scoreBand(value);
  if (value === null || !band) return <span className="text-sm text-muted">N/A</span>;
  return <span className={`text-sm font-medium tabular-nums ${TEXT[band.band]}`} title={band.label}>{formatScore(value)}</span>;
}
