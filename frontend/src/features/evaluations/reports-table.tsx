import {Ellipsis, ExternalLink, Trash2} from 'lucide-react';
import {targetLabel} from '@/features/versions/target';
import type {EvalRun} from '@/lib/api/evaluations';
import {cn} from '@/lib/cn';
import {formatDateTime} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {isRunActive} from './report';
import {ScoreBar} from './score-bar';
import {summarizeRun} from './scores';
import {RUN_STATUS} from './status';

/** A score cell: the bar, a dash while the run is still scoring. */
function RunScore({run, value, label}: {run: EvalRun; value: number | null; label: string}) {
  if (isRunActive(run) && value === null) return <span className="text-muted">—</span>;
  return <ScoreBar value={value} label={label} />;
}

/** Every saved report with its headline scores, newest first, as the body of a tile. The name opens the report and covers the row. */
export function ReportsTable({runs, documentNames, onOpen, onDelete}: {
  runs: EvalRun[];
  documentNames: Map<string, string>;
  onOpen: (run: EvalRun) => void;
  onDelete: (run: EvalRun) => void;
}) {
  return (
    <Table stack>
      <TableHead>
        <tr>
          <TableHeaderCell>Report</TableHeaderCell>
          <TableHeaderCell>Target</TableHeaderCell>
          <TableHeaderCell>Status</TableHeaderCell>
          <TableHeaderCell className="hidden text-right lg:table-cell">Questions</TableHeaderCell>
          <TableHeaderCell>Overall</TableHeaderCell>
          <TableHeaderCell className="hidden xl:table-cell">Retrieval</TableHeaderCell>
          <TableHeaderCell className="hidden xl:table-cell">Answers</TableHeaderCell>
          <TableHeaderCell className="w-10" aria-label="Actions" />
        </tr>
      </TableHead>
      <TableBody>
        {runs.map((run) => {
          const scores = summarizeRun(run.summary.metrics);
          const {label, tone} = RUN_STATUS[run.status];
          const name = documentNames.get(run.document_id) ?? 'Deleted document';
          const started = formatDateTime(run.created_at);
          return (
            <TableRow key={run.id} opens className="relative">
              <TableCell>
                <button type="button" onClick={() => onOpen(run)} className={cn(coversRow, 'block max-w-64 truncate text-left font-medium')}>{name}</button>
                <span className="block text-2xs text-muted">{started}</span>
              </TableCell>
              <TableCell data-label="Target" className="whitespace-nowrap">{targetLabel(run.config.target)}</TableCell>
              <TableCell data-label="Status" className="whitespace-nowrap">
                <Badge tone={tone} dot>
                  {label}
                </Badge>
              </TableCell>
              <TableCell data-label="Questions" className="hidden text-right lg:table-cell">{run.summary.total ?? '—'}</TableCell>
              <TableCell data-label="Overall" className="whitespace-nowrap"><RunScore run={run} value={scores.overall} label="Overall score" /></TableCell>
              <TableCell data-label="Retrieval" className="hidden whitespace-nowrap xl:table-cell"><RunScore run={run} value={scores.retrieval} label="Retrieval quality" /></TableCell>
              <TableCell data-label="Answers" className="hidden whitespace-nowrap xl:table-cell"><RunScore run={run} value={scores.answer} label="Answer quality" /></TableCell>
              <TableCell>
                <div className="relative flex justify-end">
                  <Menu>
                    <MenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for the report from ${started}`}>
                        <Ellipsis aria-hidden />
                      </Button>
                    </MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem onSelect={() => onOpen(run)}>
                        <ExternalLink aria-hidden />
                        Open report
                      </MenuItem>
                      {!isRunActive(run) ? (
                        <>
                          <MenuSeparator />
                          <MenuItem tone="danger" onSelect={() => onDelete(run)}>
                            <Trash2 aria-hidden />
                            Delete report
                          </MenuItem>
                        </>
                      ) : null}
                    </MenuContent>
                  </Menu>
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
