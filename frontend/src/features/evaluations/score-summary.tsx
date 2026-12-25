import {cn} from '@/lib/cn';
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
  /** The one coloured tile of the report. */
  lead?: boolean;
}

function Score({title, info, value, before, active, lead = false}: ScoreProps) {
  const band = scoreBand(value);
  const quiet = lead ? 'opacity-80' : 'text-muted';
  return (
    <li className={cn('flex min-h-32 min-w-0 flex-col justify-between gap-3 rounded-xl p-(--pad) [--pad:14px] md:[--pad:18px]', lead ? 'glow-card text-primary-text shadow-lg shadow-primary/20' : 'bg-surface')}>
      <div className="flex items-center gap-1">
        <h2 className="text-sm font-medium">{title}</h2>
        <InfoTip label={title} className={lead ? 'text-primary-text/80 hover:text-primary-text' : undefined}>
          <p>{info}</p>
        </InfoTip>
      </div>
      <div className="space-y-2.5">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-2xl font-semibold tracking-tight tabular-nums">{active && value === null ? '…' : formatScore(value)}</span>
          <span className={cn('text-xs', quiet)}>{band ? band.label : active ? 'In progress' : 'Not measured'}</span>
          {before !== undefined ? <TrendMark compact value={trend(value, before)} change={delta(value, before)} className={cn('ml-auto', lead && 'text-primary-text')} /> : null}
        </p>
        <Progress value={(value ?? 0) * 100} tone={lead ? 'inverse' : band ? TONE[band.band] : 'success'} label={`${title} score`} className={cn('h-1.5', lead && 'bg-white/20')} />
      </div>
    </li>
  );
}

/** The three numbers to read first: overall, retrieval quality, and answer quality as judged by a model. */
export function ScoreSummary({scores, baseline, judgeModel, active}: {scores: Scores; baseline: Scores | undefined; judgeModel: string | undefined; active: boolean}) {
  return (
    <div className="@container"><ul className="grid gap-2.5 md:gap-3.5 @xl:grid-cols-3" aria-label="Headline scores">
      <Score lead title="Overall score" info="The average of every score measured. Scores run from 0 to 1; higher is better." value={scores.overall} before={baseline ? baseline.overall : undefined} active={active} />
      <Score title="Retrieval quality" info="Did the system find the right passages? Combines context precision and context recall." value={scores.retrieval} before={baseline ? baseline.retrieval : undefined} active={active} />
      <Score
        title="Answer quality"
        info={`Are the answers factual and faithful to the passages? Faithfulness and factual correctness, scored by ${judgeModel ?? 'the judge model'}.`}
        value={scores.answer}
        before={baseline ? baseline.answer : undefined}
        active={active}
      />
    </ul></div>
  );
}
