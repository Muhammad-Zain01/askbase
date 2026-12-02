import type {EvalRun, MetricAggregate} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {delta, trend} from './comparison';
import {metricInfo, scoreBand} from './metrics';
import {ScoreBar} from './score-bar';
import {ANSWER_METRICS, RETRIEVAL_METRICS} from './scores';
import {TrendMark} from './trend-mark';

const GROUPS = [
  {title: 'Retrieval quality', blurb: 'Did the system find the right passages in your documents?', metrics: RETRIEVAL_METRICS},
  {title: 'Answer quality', blurb: 'Judged by a model: are the answers factual, and based on the passages?', metrics: ANSWER_METRICS},
] as const;

function Coverage({aggregate}: {aggregate: MetricAggregate}) {
  const parts = [`${aggregate.scored} scored`];
  if (aggregate.errors) parts.push(`${aggregate.errors} judge ${aggregate.errors === 1 ? 'error' : 'errors'}`);
  if (aggregate.not_applicable) parts.push(`${aggregate.not_applicable} N/A`);
  return <span className="text-xs text-muted">{parts.join(' · ')}</span>;
}

/** Each metric on its own line, grouped into retrieval and answer quality, with what it measures and what a low score means. */
export function MetricBreakdown({run, baseline}: {run: EvalRun; baseline: EvalRun | undefined}) {
  const metrics = run.summary.metrics ?? {};
  const groups = GROUPS.map((group) => ({...group, shown: group.metrics.filter((name) => name in metrics)})).filter((group) => group.shown.length);
  if (!groups.length) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="rounded-lg border border-border bg-surface">
          <header className="border-b border-border px-5 py-3">
            <h3 className="text-sm font-semibold">{group.title}</h3>
            <p className="text-xs text-muted">{group.blurb}</p>
          </header>
          <ul className="divide-y divide-border">
            {group.shown.map((name) => {
              const aggregate = metrics[name]!;
              const info = metricInfo(name);
              const band = scoreBand(aggregate.mean);
              const before = baseline?.summary.metrics?.[name]?.mean ?? null;
              return (
                <li key={name} className="space-y-1.5 px-5 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium">{info.label}</span>
                    <span className="flex items-center gap-2">
                      <ScoreBar value={aggregate.mean} label={info.label} className="w-24" />
                      {band ? <Badge tone={band.tone}>{band.label}</Badge> : null}
                    </span>
                  </div>
                  <p className="text-xs text-muted">{info.question}</p>
                  {band && band.band !== 'strong' ? <p className="text-xs text-muted"><span className="font-medium text-fg">Watch for:</span> {info.lowMeans}</p> : null}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Coverage aggregate={aggregate} />
                    {baseline ? <TrendMark value={trend(aggregate.mean, before)} change={delta(aggregate.mean, before)} /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
