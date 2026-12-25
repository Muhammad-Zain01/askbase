import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';
import type {EvalResult} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {Tile, TileTable, TileToolbar} from '@/ui/tile';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {delta, trend} from './comparison';
import {metricState} from './metrics';
import {resultOutcome} from './report';
import {ScoreBar} from './score-bar';
import {summarizeResult} from './scores';
import {TrendMark} from './trend-mark';

function Outcome({result}: {result: EvalResult}) {
  const behavior = result.data.metrics?.expected_behavior;
  if (result.data.case.kind !== 'answer' && behavior) {
    const state = metricState(behavior);
    if (state.kind === 'scored') return <Badge dot tone={state.value === 1 ? 'success' : 'danger'}>{state.value === 1 ? 'Passed' : 'Failed'}</Badge>;
  }
  const outcome = resultOutcome(result);
  return outcome === 'error' ? <Badge dot tone="danger">Error</Badge> : outcome === 'weak' ? <Badge dot tone="warning">Needs attention</Badge> : <Badge dot tone="success">OK</Badge>;
}

/** Every question with its overall score. Open a row for each metric, the answer, and the passages retrieved. */
export function ResultsTable({results, baseline, selectedId, onOpen, filter}: {/** The filter above the table. */ filter: ReactNode; results: EvalResult[]; baseline: EvalResult[] | undefined; selectedId: string; onOpen: (result: EvalResult) => void}) {
  const before = new Map((baseline ?? []).map((result) => [result.case_id, summarizeResult(result).overall]));
  return (
    <Tile>
      <TileToolbar>{filter}</TileToolbar>
      <TileTable><Table stack>
        <TableHead>
          <tr>
            <TableHeaderCell>Question</TableHeaderCell>
            <TableHeaderCell className="w-36">Overall</TableHeaderCell>
            {baseline ? <TableHeaderCell>vs compared</TableHeaderCell> : null}
            <TableHeaderCell className="w-px">Result</TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {results.map((result) => {
            const overall = summarizeResult(result).overall;
            const behavior = result.data.case.kind !== 'answer';
            return (
              <TableRow key={result.id} selected={result.case_id === selectedId} opens className="relative">
                <TableCell className="w-full max-w-0">
                  <button type="button" onClick={() => onOpen(result)} className={cn(coversRow, 'block w-full truncate text-left font-medium')}>
                    {result.data.case.question}
                  </button>
                </TableCell>
                <TableCell data-label="Overall" className="whitespace-nowrap">{behavior ? <span className="text-xs text-muted">Behavior test</span> : <ScoreBar value={overall} label="Overall" />}</TableCell>
                {baseline ? (
                  <TableCell data-label="Change" className="whitespace-nowrap">
                    {behavior || !before.has(result.case_id) ? <span className="text-muted">—</span> : <TrendMark compact value={trend(overall, before.get(result.case_id) ?? null)} change={delta(overall, before.get(result.case_id) ?? null)} />}
                  </TableCell>
                ) : null}
                <TableCell className="whitespace-nowrap">
                  <Outcome result={result} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table></TileTable>
    </Tile>
  );
}
