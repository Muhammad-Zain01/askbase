import {targetLabel} from '@/features/releases/target';
import type {EvalRun} from '@/lib/api/evaluations';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {InfoTip} from '@/ui/info-tip';
import {Field} from '@/ui/input';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {canCompare, differences, incompatibilities, NOISE} from './comparison';

const NONE = 'none';
const label = (run: EvalRun) => `${targetLabel(run.config.target)} · ${formatDateTime(run.created_at)} · ${run.config.rag.chat_model}`;

interface CompareSectionProps {
  run: EvalRun;
  candidates: EvalRun[];
  baselineId: string;
  onBaseline: (id: string) => void;
  baseline: {run: EvalRun | undefined; loading: boolean; error: string | undefined};
}

/**
 * Compare this report with an earlier one. Only reports that asked the same questions and were graded the same way
 * are offered, because otherwise a score difference might just be a different test. The scores themselves then show
 * their change in the cards and the table above.
 */
export function CompareSection({run, candidates, baselineId, onBaseline, baseline}: CompareSectionProps) {
  const others = candidates.filter((other) => other.id !== run.id);
  const compatible = others.filter((other) => canCompare(run, other));
  const blocked = others.filter((other) => !canCompare(run, other));
  const changed = baseline.run ? differences(run, baseline.run) : [];

  return (
    <section aria-label="Compare reports" className="space-y-3 rounded-lg border border-border bg-surface p-5">
      <div className="flex items-center gap-1.5">
        <h3 className="text-base font-semibold">Compare with another report</h3>
        <InfoTip label="comparing reports">
          <p>See whether a change helped. Differences under {NOISE.toFixed(2)} count as no real change, because judge scores vary slightly between identical runs.</p>
        </InfoTip>
      </div>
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
          <summary className="focus-ring cursor-pointer rounded-sm text-muted">Why can’t I compare with {blocked.length === 1 ? 'the other report' : `the other ${blocked.length} reports`}?</summary>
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
      {baseline.run ? (
        <div>
          <h4 className="mb-1 text-xs font-medium text-muted">What changed between the two runs</h4>
          {changed.length ? (
            <Table className="rounded-md border border-border">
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
            <p className="text-sm text-muted">Nothing recorded as different. Any score difference is judge noise or something this report does not track.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
