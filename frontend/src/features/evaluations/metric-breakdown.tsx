import type {EvalRun, MetricAggregate} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {InfoTip} from '@/ui/info-tip';
import {delta, trend} from './comparison';
import {METRIC_INFO, metricInfo, metricLabel, RANKED_METRICS, scoreBand} from './metrics';
import {ScoreBar} from './score-bar';
import {ANSWER_METRICS, RETRIEVAL_METRICS} from './scores';
import {TrendMark} from './trend-mark';

const GROUPS = [
  {title: 'Retrieval', metrics: RETRIEVAL_METRICS, ranked: false},
  {title: 'Ranked retrieval', metrics: RANKED_METRICS, ranked: true},
  {title: 'Answers', metrics: ANSWER_METRICS, ranked: false},
] as const;

function coverage(aggregate: MetricAggregate) {
  const parts = [`${aggregate.scored} scored`];
  if (aggregate.errors) parts.push(`${aggregate.errors} judge ${aggregate.errors === 1 ? 'error' : 'errors'}`);
  if (aggregate.not_applicable) parts.push(`${aggregate.not_applicable} N/A`);
  return parts.join(' · ');
}

/** One row per metric. What it measures, what a low score means and how many questions it covers sit behind "i". */
export function MetricBreakdown({run, baseline, behavior}: {run: EvalRun; baseline: EvalRun | undefined; behavior: {passed: number; total: number}}) {
  const metrics = run.summary.metrics ?? {};
  const groups = GROUPS.map((group) => ({...group, shown: group.metrics.filter((name) => name in metrics)})).filter((group) => group.shown.length);
  if (!groups.length && !behavior.total) return <p className="text-sm text-muted">No scores yet.</p>;
  return (
    <div className="divide-y divide-border rounded-lg border border-border bg-surface shadow-xs">
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="px-5 py-4">
          <h3 className="mb-1 text-2xs font-semibold uppercase tracking-wide text-muted">{group.title}</h3>
          <ul>
            {group.shown.map((name) => {
              const aggregate = metrics[name]!;
              const info = metricInfo(name);
              const label = metricLabel(name, group.ranked ? run.config.rag.top_k : undefined);
              const band = scoreBand(aggregate.mean);
              const sameCutoff = !group.ranked || baseline?.config.rag.top_k === run.config.rag.top_k;
              const before = sameCutoff ? baseline?.summary.metrics?.[name]?.mean ?? null : null;
              return (
                <li key={name} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5">
                  <span className="flex min-w-48 flex-1 items-center gap-1.5">
                    <span className="font-medium">{label}</span>
                    <InfoTip label={label}>
                      <p>{info.question}</p>
                      {info.lowMeans ? (
                        <p className="text-muted">
                          <span className="font-medium text-fg">A low score means:</span> {info.lowMeans}
                        </p>
                      ) : null}
                      <p className="text-muted">{coverage(aggregate)}</p>
                    </InfoTip>
                    {aggregate.errors ? <Badge tone="danger">{aggregate.errors} {aggregate.errors === 1 ? 'error' : 'errors'}</Badge> : null}
                  </span>
                  {baseline ? <TrendMark value={trend(aggregate.mean, before)} change={delta(aggregate.mean, before)} /> : null}
                  <ScoreBar value={aggregate.mean} label={label} className="w-32" />
                  <span className="w-16 text-right">{band ? <Badge tone={band.tone}>{band.label}</Badge> : null}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {behavior.total > 0 ? (
        <div className="flex items-center gap-1.5 px-5 py-4">
          <span className="font-medium">Behavior tests</span>
          <InfoTip label="Behavior tests">
            <p>{METRIC_INFO.expected_behavior.how}</p>
          </InfoTip>
          <span className="ml-auto tabular-nums text-muted">
            {behavior.passed} of {behavior.total} passed
          </span>
        </div>
      ) : null}
    </div>
  );
}
