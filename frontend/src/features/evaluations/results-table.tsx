import type {ResultLine} from '@/lib/api/evaluations';
import {cn} from '@/lib/cn';
import {Badge} from '@/ui/badge';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import type {Change} from './compare';
import {CHANGE, VERDICT} from './labels';

/** Every tested question. Its text opens the answer and covers the row. */
export function ResultsTable({results, changes, selectedId, onOpen}: {results: ResultLine[]; /** What changed since the earlier run, by question. */ changes: Map<string, Change>; selectedId: string; onOpen: (result: ResultLine) => void}) {
  return (
    <Table stack>
      <TableHead>
        <tr>
          <TableHeaderCell>Question</TableHeaderCell>
          <TableHeaderCell>What happened</TableHeaderCell>
          <TableHeaderCell>Result</TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {results.map((result) => {
          const {label, tone} = VERDICT[result.verdict];
          const change = changes.get(result.question_id);
          return (
            <TableRow key={result.question_id} selected={result.question_id === selectedId} opens className="relative">
              <TableCell className="sm:w-1/2">
                <button type="button" onClick={() => onOpen(result)} className={cn(coversRow, 'line-clamp-2 w-full text-left font-medium whitespace-normal')}>
                  {result.question}
                </button>
              </TableCell>
              <TableCell data-label="What happened"><span className="line-clamp-2 whitespace-normal">{result.summary || '—'}</span></TableCell>
              <TableCell data-label="Result" className="whitespace-nowrap">
                <span className="flex flex-wrap gap-1.5 sm:flex-nowrap">
                  <Badge tone={tone} dot>{label}</Badge>
                  {change ? <Badge tone={CHANGE[change].tone}>{CHANGE[change].label}</Badge> : null}
                </span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
