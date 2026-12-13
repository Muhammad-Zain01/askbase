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
    <li className="flex min-w-0 flex-col gap-1.5 px-(--pad) py-3">
      <div className="flex items-center gap-1">
        <h2 className="text-xs text-muted">{title}</h2>
        <InfoTip label={title}>
          <p>{info}</p>
        </InfoTip>
      </div>
      <p className="flex items-baseline gap-2">
        <span className="text-lg font-semibold tabular-nums">{active && value === null ? '…' : formatScore(value)}</span>
        {band ? <span className="text-xs text-muted">{band.label}</span> : <span className="text-xs text-muted">{active ? 'In progress' : 'Not measured'}</span>}
        {before !== undefined ? <TrendMark compact value={trend(value, before)} change={delta(value, before)} className="ml-auto" /> : null}
      </p>
      <Progress value={(value ?? 0) * 100} tone={band ? TONE[band.band] : 'success'} label={`${title} score`} className="h-1" />
    </li>
  );
}

/** The three numbers to read first, as one strip: overall, retrieval quality, and answer quality as judged by a model. */
export function ScoreSummary({scores, baseline, judgeModel, active}: {scores: Scores; baseline: Scores | undefined; judgeModel: string | undefined; active: boolean}) {
  return (
    <ul className="grid divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0" aria-label="Headline scores">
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
