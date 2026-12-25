import {Gauge} from 'lucide-react';
import type {EvalRun, MetricAggregate} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {Tile, TileTable} from '@/ui/tile';
import {EmptyState} from '@/ui/empty-state';
import {InfoTip} from '@/ui/info-tip';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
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

/** One table row per metric, grouped. What it measures, what a low score means and how many questions it covers. */
export function MetricBreakdown({run, baseline, behavior}: {run: EvalRun; baseline: EvalRun | undefined; behavior: {passed: number; total: number}}) {
  const metrics = run.summary.metrics ?? {};
  const groups = GROUPS.map((group) => ({...group, shown: group.metrics.filter((name) => name in metrics)})).filter((group) => group.shown.length);
  if (!groups.length && !behavior.total) return <Tile><EmptyState icon={<Gauge aria-hidden />} title="No scores yet" /></Tile>;
  const columns = baseline ? 5 : 4;
  return (
    <Tile>
      <TileTable><Table>
        <TableHead>
          <tr>
            <TableHeaderCell>Metric</TableHeaderCell>
            <TableHeaderCell className="hidden sm:table-cell">Coverage</TableHeaderCell>
            {baseline ? <TableHeaderCell className="text-right">Change</TableHeaderCell> : null}
            <TableHeaderCell>Score</TableHeaderCell>
            <TableHeaderCell className="w-20">Reading</TableHeaderCell>
          </tr>
        </TableHead>
        {groups.map((group) => (
          <TableBody key={group.title} aria-label={group.title}>
            <tr>
              <th colSpan={columns} scope="colgroup" className="px-[calc(var(--pad)-8px)] pt-5 pb-1 text-left text-xs font-medium text-muted">
                {group.title}
              </th>
            </tr>
            {group.shown.map((name) => {
              const aggregate = metrics[name]!;
              const info = metricInfo(name);
              const label = metricLabel(name, group.ranked ? run.config.rag.top_k : undefined);
              const band = scoreBand(aggregate.mean);
              const sameCutoff = !group.ranked || baseline?.config.rag.top_k === run.config.rag.top_k;
              const before = sameCutoff ? baseline?.summary.metrics?.[name]?.mean ?? null : null;
              return (
                <TableRow key={name}>
                  <TableCell>
                    <span className="flex items-center gap-1.5">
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
                      {aggregate.errors ? (
                        <Badge tone="danger">
                          {aggregate.errors} {aggregate.errors === 1 ? 'error' : 'errors'}
                        </Badge>
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap text-xs text-muted sm:table-cell">{coverage(aggregate)}</TableCell>
                  {baseline ? (
                    <TableCell className="text-right">
                      <TrendMark compact value={trend(aggregate.mean, before)} change={delta(aggregate.mean, before)} />
                    </TableCell>
                  ) : null}
                  <TableCell>
                    <ScoreBar value={aggregate.mean} label={label} />
                  </TableCell>
                  <TableCell>{band ? <Badge tone={band.tone}>{band.label}</Badge> : null}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        ))}
        {behavior.total > 0 ? (
          <TableBody aria-label="Behavior">
            <tr>
              <th colSpan={columns} scope="colgroup" className="px-[calc(var(--pad)-8px)] pt-5 pb-1 text-left text-xs font-medium text-muted">
                Behavior
              </th>
            </tr>
            <TableRow>
              <TableCell colSpan={columns - 1}>
                <span className="flex items-center gap-1.5">
                  <span className="font-medium">Behavior tests</span>
                  <InfoTip label="Behavior tests">
                    <p className="font-semibold">{METRIC_INFO.expected_behavior.question}</p>
                    <p>{METRIC_INFO.expected_behavior.how}</p>
                  </InfoTip>
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap text-right text-muted">
                {behavior.passed} of {behavior.total} passed
              </TableCell>
            </TableRow>
          </TableBody>
        ) : null}
      </Table></TileTable>
    </Tile>
  );
}
