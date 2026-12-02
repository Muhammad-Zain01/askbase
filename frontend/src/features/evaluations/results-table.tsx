import {ChevronRight} from 'lucide-react';
import type {EvalResult} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {delta, trend} from './comparison';
import {formatScore, metricInfo, metricState, scoreBand} from './metrics';
import {resultOutcome} from './report';
import {ScoreBar} from './score-bar';
import {SCORED_METRICS, summarizeResult} from './scores';
import {TrendMark} from './trend-mark';

function MetricCell({result, name}: {result: EvalResult; name: string}) {
  const metric = result.data.metrics?.[name];
  if (!metric) return <span className="text-muted">—</span>;
  const state = metricState(metric);
  if (state.kind === 'error') return <span className="text-sm font-medium text-danger" title="The judge failed. This is not a zero score.">Error</span>;
  if (state.kind === 'not_applicable') return <span className="text-sm text-muted">N/A</span>;
  const tone = scoreBand(state.value)?.tone;
  return <span className={`text-sm font-medium tabular-nums ${tone === 'success' ? 'text-success' : tone === 'warning' ? 'text-warning' : 'text-danger'}`}>{formatScore(state.value)}</span>;
}

function Outcome({result}: {result: EvalResult}) {
  const behavior = result.data.metrics?.expected_behavior;
  if (result.data.case.kind !== 'answer' && behavior) {
    const state = metricState(behavior);
    if (state.kind === 'scored') return <Badge tone={state.value === 1 ? 'success' : 'danger'}>{state.value === 1 ? 'Passed' : 'Failed'}</Badge>;
  }
  const outcome = resultOutcome(result);
  return outcome === 'error' ? <Badge tone="danger">Error</Badge> : outcome === 'weak' ? <Badge tone="warning">Needs attention</Badge> : <Badge tone="success">OK</Badge>;
}

/** Every question's scores in one table. Click a row to see the answer, the passages retrieved and why it scored as it did. */
export function ResultsTable({results, baseline, selectedId, onOpen}: {results: EvalResult[]; baseline: EvalResult[] | undefined; selectedId: string; onOpen: (result: EvalResult) => void}) {
  const before = new Map((baseline ?? []).map((result) => [result.case_id, summarizeResult(result).overall]));
  return (
    <div className="rounded-lg border border-border bg-surface">
      <Table>
        <TableHead>
          <tr>
            <TableHeaderCell>Question</TableHeaderCell>
            <TableHeaderCell>Overall</TableHeaderCell>
            {SCORED_METRICS.map((name) => (
              <TableHeaderCell key={name} className="hidden xl:table-cell">
                {metricInfo(name).label}
              </TableHeaderCell>
            ))}
            {baseline ? <TableHeaderCell>vs compared</TableHeaderCell> : null}
            <TableHeaderCell>Result</TableHeaderCell>
            <TableHeaderCell className="w-8" aria-label="Open" />
          </tr>
        </TableHead>
        <TableBody>
          {results.map((result) => {
            const overall = summarizeResult(result).overall;
            const behavior = result.data.case.kind !== 'answer';
            return (
              <TableRow key={result.id} selected={result.case_id === selectedId} onClick={() => onOpen(result)} className="group">
                <TableCell className="w-full max-w-0 py-2.5">
                  <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(result); }} className="focus-ring line-clamp-2 w-full whitespace-normal rounded-sm text-left font-medium">
                    {result.data.case.question}
                  </button>
                </TableCell>
                <TableCell className="whitespace-nowrap">{behavior ? <span className="text-sm text-muted">Behavior test</span> : <ScoreBar value={overall} label="Overall" className="w-12" />}</TableCell>
                {SCORED_METRICS.map((name) => (
                  <TableCell key={name} className="hidden xl:table-cell">
                    <MetricCell result={result} name={name} />
                  </TableCell>
                ))}
                {baseline ? (
                  <TableCell className="whitespace-nowrap">
                    {behavior || !before.has(result.case_id) ? <span className="text-muted">—</span> : <TrendMark compact value={trend(overall, before.get(result.case_id) ?? null)} change={delta(overall, before.get(result.case_id) ?? null)} />}
                  </TableCell>
                ) : null}
                <TableCell className="whitespace-nowrap">
                  <Outcome result={result} />
                </TableCell>
                <TableCell>
                  <ChevronRight className="size-4 text-muted/60 transition-colors group-hover:text-fg" aria-hidden />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
