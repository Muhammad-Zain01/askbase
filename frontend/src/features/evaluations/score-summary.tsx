import {cn} from '@/lib/cn';
import {Badge} from '@/ui/badge';
import {Progress} from '@/ui/progress';
import {delta, trend} from './comparison';
import {formatScore, scoreBand, type ScoreBand} from './metrics';
import {TrendMark} from './trend-mark';
import type {ScoreSummary as Scores} from './scores';

const TONE: Record<ScoreBand, 'success' | 'warning' | 'danger'> = {strong: 'success', mixed: 'warning', weak: 'danger'};

interface CardProps {
  title: string;
  question: string;
  note?: string;
  value: number | null;
  before: number | null | undefined;
  prominent?: boolean;
  /** True while the run is still being scored: no score yet is not the same as a score that could not be measured. */
  active: boolean;
}

function ScoreCard({title, question, note, value, before, prominent, active}: CardProps) {
  const band = scoreBand(value);
  return (
    <li className={cn('space-y-3 rounded-lg border p-5', prominent ? 'border-primary/30 bg-primary/5' : 'border-border bg-surface')}>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="text-xs text-muted">{question}</p>
      </div>
      <p className="flex items-baseline gap-3">
        <span className={cn('font-heading font-semibold tabular-nums', prominent ? 'text-5xl' : 'text-4xl')}>{active && value === null ? '…' : formatScore(value)}</span>
        {band ? <Badge tone={band.tone}>{band.label}</Badge> : <Badge tone="neutral">{active ? 'In progress' : 'Not measured'}</Badge>}
      </p>
      {value !== null && band ? <Progress value={value * 100} tone={TONE[band.band]} label={`${title} score`} /> : null}
      {before !== undefined ? (
        <p className="text-xs">
          <span className="text-muted">Compared report {formatScore(before)} · </span>
          <TrendMark value={trend(value, before)} change={delta(value, before)} />
        </p>
      ) : null}
      {note ? <p className="text-xs text-muted">{note}</p> : null}
    </li>
  );
}

/** The three numbers to read first: overall, retrieval quality, and answer quality as judged by a model. */
export function ScoreSummary({scores, baseline, judgeModel, active}: {scores: Scores; baseline: Scores | undefined; judgeModel: string | undefined; active: boolean}) {
  return (
    <ul className="grid gap-3 md:grid-cols-3" aria-label="Headline scores">
      <ScoreCard title="Overall score" question="The average of every score measured." value={scores.overall} before={baseline ? baseline.overall : undefined} active={active} prominent />
      <ScoreCard title="Retrieval quality" question="Did the system find the right passages?" note="Context precision and context recall." value={scores.retrieval} before={baseline ? baseline.retrieval : undefined} active={active} />
      <ScoreCard
        title="Answer quality"
        question="Are the answers factual and faithful to the passages?"
        note={`Faithfulness and factual correctness, scored by ${judgeModel ?? 'the judge model'}.`}
        value={scores.answer}
        before={baseline ? baseline.answer : undefined}
        active={active}
      />
    </ul>
  );
}
