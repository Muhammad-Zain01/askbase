import {Ellipsis, ExternalLink, Trash2} from 'lucide-react';
import {targetLabel} from '@/features/versions/target';
import type {EvalRun} from '@/lib/api/evaluations';
import {formatDateTime} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {isRunActive} from './report';
import {ScoreBar} from './score-bar';
import {summarizeRun} from './scores';
import {RUN_STATUS} from './status';

/** A score cell: the bar, a dash while the run is still scoring. */
function RunScore({run, value, label}: {run: EvalRun; value: number | null; label: string}) {
  if (isRunActive(run) && value === null) return <span className="text-muted">—</span>;
  return <ScoreBar value={value} label={label} />;
}

/** Every saved report with its headline scores, newest first, as the body of a card. Click a row to read it. */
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
          <TableHeaderCell className="hidden lg:table-cell">Started</TableHeaderCell>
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
            <TableRow key={run.id} onClick={() => onOpen(run)}>
              <TableCell>
                <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(run); }} className="focus-ring flex max-w-64 items-baseline gap-2 rounded-sm text-left">
                  <span className="truncate font-medium">{name}</span>
                  <span className="shrink-0 font-mono text-xs text-muted">{run.id.slice(0, 8)}</span>
                </button>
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
              <TableCell data-label="Started" className="hidden whitespace-nowrap text-xs text-muted lg:table-cell">{started}</TableCell>
              <TableCell>
                <div className="flex justify-end" onClick={(event) => event.stopPropagation()}>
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
