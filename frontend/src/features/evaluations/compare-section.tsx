import {targetLabel} from '@/features/releases/target';
import type {EvalRun} from '@/lib/api/evaluations';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {Field} from '@/ui/input';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {canCompare, delta, differences, incompatibilities, NOISE, trend} from './comparison';
import {formatScore, metricLabel} from './metrics';
import {ANSWER_METRICS, RETRIEVAL_METRICS, summarizeRun} from './scores';
import {TrendMark} from './trend-mark';

const NONE = 'none';
const label = (run: EvalRun) => `${targetLabel(run.config.target)} · ${formatDateTime(run.created_at)} · ${run.config.rag.chat_model}`;

interface CompareSectionProps {
  run: EvalRun;
  candidates: EvalRun[];
  baselineId: string;
  onBaseline: (id: string) => void;
  baseline: {run: EvalRun | undefined; loading: boolean; error: string | undefined};
}

/** Score rows for the two runs: the three headline scores, then each unranked metric both runs measured. */
function scoreRows(run: EvalRun, other: EvalRun) {
  const now = summarizeRun(run.summary.metrics);
  const before = summarizeRun(other.summary.metrics);
  const headline = [
    {key: 'overall', label: 'Overall score', current: now.overall, baseline: before.overall},
    {key: 'retrieval', label: 'Retrieval quality', current: now.retrieval, baseline: before.retrieval},
    {key: 'answer', label: 'Answer quality', current: now.answer, baseline: before.answer},
  ];
  const metrics = [...RETRIEVAL_METRICS, ...ANSWER_METRICS]
    .filter((name) => run.summary.metrics?.[name] && other.summary.metrics?.[name])
    .map((name) => ({key: name, label: metricLabel(name), current: run.summary.metrics?.[name]?.mean ?? null, baseline: other.summary.metrics?.[name]?.mean ?? null}));
  return {headline, metrics};
}

/**
 * Compare this report with an earlier one. Only reports that asked the same questions and were graded the same way
 * are offered, because otherwise a score difference might just be a different test.
 */
export function CompareSection({run, candidates, baselineId, onBaseline, baseline}: CompareSectionProps) {
  const others = candidates.filter((other) => other.id !== run.id);
  const compatible = others.filter((other) => canCompare(run, other));
  const blocked = others.filter((other) => !canCompare(run, other));
  const changed = baseline.run ? differences(run, baseline.run) : [];
  const rows = baseline.run ? scoreRows(run, baseline.run) : undefined;

  return (
    <Card aria-label="Compare reports" role="region">
      <CardHeader
        title="Compare with another report"
        info={<p>See whether a change helped. Differences under {NOISE.toFixed(2)} count as no real change, because judge scores vary slightly between identical runs.</p>}
      />
      <CardContent className="space-y-3">
        {others.length === 0 ? (
          <p className="text-sm text-muted">Nothing to compare yet. Change a setting, then run the same questions again.</p>
        ) : compatible.length ? (
          <Field label="Compare with" className="max-w-md">
            {(props) => <Select {...props} value={baselineId || NONE} onValueChange={(id) => onBaseline(id === NONE ? '' : id)} options={[{value: NONE, label: 'No comparison'}, ...compatible.map((other) => ({value: other.id, label: label(other)}))]} />}
          </Field>
        ) : (
          <Alert tone="info">No other report can be compared fairly with this one. The reasons are listed below.</Alert>
        )}
        {blocked.length ? (
          <details className="rounded-md border border-border px-3 py-2 text-sm">
            <summary className="focus-ring cursor-pointer rounded-sm text-xs text-muted">Why can’t I compare with {blocked.length === 1 ? 'the other report' : `the other ${blocked.length} reports`}?</summary>
            <ul className="mt-2 space-y-2 text-xs">
              {blocked.map((other) => (
                <li key={other.id}>
                  <span className="font-medium">{formatDateTime(other.created_at)}</span>
                  <ul className="list-disc pl-4 text-muted">
                    {incompatibilities(run, other).map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {baselineId && baseline.error ? <Alert tone="danger">Could not load the other report: {baseline.error}</Alert> : null}
        {baselineId && baseline.loading ? <Skeleton className="h-16" /> : null}
      </CardContent>

      {rows ? (
        <div className="border-t border-border">
          <h4 className="px-(--pad) pt-3 pb-2 text-xs font-medium text-muted">Scores</h4>
          <Table>
            <TableHead>
              <tr>
                <TableHeaderCell>Score</TableHeaderCell>
                <TableHeaderCell className="text-right">This report</TableHeaderCell>
                <TableHeaderCell className="text-right">Compared with</TableHeaderCell>
                <TableHeaderCell className="text-right">Change</TableHeaderCell>
              </tr>
            </TableHead>
            <TableBody>
              {[...rows.headline, ...rows.metrics].map((row) => (
                <TableRow key={row.key}>
                  <TableCell className={rows.headline.includes(row) ? 'font-medium' : 'text-muted'}>{row.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatScore(row.current)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted">{formatScore(row.baseline)}</TableCell>
                  <TableCell className="text-right">
                    <TrendMark compact value={trend(row.current, row.baseline)} change={delta(row.current, row.baseline)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      {baseline.run ? (
        <div className="border-t border-border">
          <h4 className="px-(--pad) pt-3 pb-2 text-xs font-medium text-muted">What changed between the two runs</h4>
          {changed.length ? (
            <Table>
              <TableHead>
                <tr>
                  <TableHeaderCell>Setting</TableHeaderCell>
                  <TableHeaderCell>This report</TableHeaderCell>
                  <TableHeaderCell>Compared with</TableHeaderCell>
                </tr>
              </TableHead>
              <TableBody>
                {changed.map((row) => (
                  <TableRow key={row.label}>
                    <TableCell className="font-medium">{row.label}</TableCell>
                    <TableCell>{row.current}</TableCell>
                    <TableCell className="text-muted">{row.baseline}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="px-(--pad) pb-3 text-sm text-muted">Nothing recorded as different. Any score difference is judge noise or something this report does not track.</p>
          )}
        </div>
      ) : null}
    </Card>
  );
}
