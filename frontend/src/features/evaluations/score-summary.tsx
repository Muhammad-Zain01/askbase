import {Badge} from '@/ui/badge';
import {InfoTip} from '@/ui/info-tip';
import {Progress} from '@/ui/progress';
import {delta, trend} from './comparison';
import {formatScore, scoreBand, type ScoreBand} from './metrics';
import {TrendMark} from './trend-mark';
import type {ScoreSummary as Scores} from './scores';

const TONE: Record<ScoreBand, 'success' | 'warning' | 'danger'> = {strong: 'success', mixed: 'warning', weak: 'danger'};

interface ScoreProps {
  title: string;
  info: string;
  value: number | null;
  before: number | null | undefined;
  /** True while the run is still being scored: no score yet is not the same as a score that could not be measured. */
  active: boolean;
}

function Score({title, info, value, before, active}: ScoreProps) {
  const band = scoreBand(value);
  return (
    <li className="space-y-3 p-5">
      <div className="flex items-center gap-1.5">
        <h2 className="text-xs font-medium text-muted">{title}</h2>
        <InfoTip label={title}>
          <p>{info}</p>
        </InfoTip>
      </div>
      <p className="flex items-center justify-between gap-3">
        <span className="font-heading text-3xl font-semibold tabular-nums tracking-[-0.02em]">{active && value === null ? '…' : formatScore(value)}</span>
        {band ? <Badge tone={band.tone}>{band.label}</Badge> : <Badge tone="neutral">{active ? 'In progress' : 'Not measured'}</Badge>}
      </p>
      <Progress value={(value ?? 0) * 100} tone={band ? TONE[band.band] : 'success'} label={`${title} score`} />
      {before !== undefined ? (
        <p className="text-2xs">
          <span className="text-muted">Was {formatScore(before)} · </span>
          <TrendMark value={trend(value, before)} change={delta(value, before)} />
        </p>
      ) : null}
    </li>
  );
}

/** The three numbers to read first: overall, retrieval quality, and answer quality as judged by a model. */
export function ScoreSummary({scores, baseline, judgeModel, active}: {scores: Scores; baseline: Scores | undefined; judgeModel: string | undefined; active: boolean}) {
  return (
    <ul className="grid divide-y divide-border rounded-lg border border-border bg-surface shadow-xs sm:grid-cols-3 sm:divide-x sm:divide-y-0" aria-label="Headline scores">
      <Score title="Overall score" info="The average of every score measured. Scores run from 0 to 1; higher is better." value={scores.overall} before={baseline ? baseline.overall : undefined} active={active} />
      <Score title="Retrieval quality" info="Did the system find the right passages? Combines context precision and context recall." value={scores.retrieval} before={baseline ? baseline.retrieval : undefined} active={active} />
      <Score
        title="Answer quality"
        info={`Are the answers factual and faithful to the passages? Faithfulness and factual correctness, scored by ${judgeModel ?? 'the judge model'}.`}
        value={scores.answer}
        before={baseline ? baseline.answer : undefined}
        active={active}
      />
    </ul>
  );
}
