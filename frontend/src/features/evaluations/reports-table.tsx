import {ChevronRight, FileText, Trash2} from 'lucide-react';
import {targetLabel} from '@/features/releases/target';
import type {EvalRun} from '@/lib/api/evaluations';
import {formatDateTime, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {isRunActive} from './report';
import {ScoreBar, ScoreNumber} from './score-bar';
import {summarizeRun} from './scores';
import {RUN_STATUS} from './status';

/** Every saved report with its headline scores, newest first. Click one to read it. */
export function ReportsTable({runs, documentNames, onOpen, onDelete}: {
  runs: EvalRun[];
  documentNames: Map<string, string>;
  onOpen: (run: EvalRun) => void;
  onDelete: (run: EvalRun) => void;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface">
      <Table stack>
        <TableHead>
          <tr>
            <TableHeaderCell>Report</TableHeaderCell>
            <TableHeaderCell className="hidden xl:table-cell">Document</TableHeaderCell>
            <TableHeaderCell>Overall</TableHeaderCell>
            <TableHeaderCell className="hidden lg:table-cell">Retrieval</TableHeaderCell>
            <TableHeaderCell className="hidden lg:table-cell">Answers</TableHeaderCell>
            <TableHeaderCell className="hidden xl:table-cell">Questions</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell className="w-8" aria-label="Actions" />
          </tr>
        </TableHead>
        <TableBody>
          {runs.map((run) => {
            const scores = summarizeRun(run.summary.metrics);
            const {label, tone} = RUN_STATUS[run.status];
            return (
              <TableRow key={run.id} onClick={() => onOpen(run)} className="group">
                <TableCell className="py-2.5">
                  <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(run); }} className="focus-ring whitespace-nowrap rounded-sm text-left font-medium">
                    {formatDateTime(run.created_at)}
                  </button>
                  <span className="block max-w-44 truncate text-xs text-muted">
                    <span className="xl:hidden">{documentNames.get(run.document_id) ?? 'Deleted document'} · </span>
                    {targetLabel(run.config.target)} · {run.config.rag.chat_model}
                  </span>
                </TableCell>
                <TableCell className="hidden xl:table-cell">
                  <span className="flex max-w-56 items-center gap-1.5 text-muted">
                    <FileText className="size-3.5 shrink-0" aria-hidden />
                    <span className="truncate">{documentNames.get(run.document_id) ?? 'Deleted document'}</span>
                  </span>
                </TableCell>
                <TableCell data-label="Overall" className="whitespace-nowrap">{isRunActive(run) && scores.overall === null ? <span className="text-sm text-muted">Running…</span> : <ScoreBar value={scores.overall} label="Overall score" className="w-12" />}</TableCell>
                <TableCell data-label="Retrieval" className="hidden whitespace-nowrap lg:table-cell">{isRunActive(run) ? <span className="text-muted">—</span> : <ScoreNumber value={scores.retrieval} />}</TableCell>
                <TableCell data-label="Answers" className="hidden whitespace-nowrap lg:table-cell">{isRunActive(run) ? <span className="text-muted">—</span> : <ScoreNumber value={scores.answer} />}</TableCell>
                <TableCell className="hidden whitespace-nowrap tabular-nums xl:table-cell">{run.summary.total !== undefined ? pluralize(run.summary.total, 'question') : '—'}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Badge tone={tone} dot>
                    {label}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    {!isRunActive(run) ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="hover:text-danger"
                        aria-label={`Delete report from ${formatDateTime(run.created_at)}`}
                        title="Delete report"
                        onClick={(event) => { event.stopPropagation(); onDelete(run); }}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    ) : null}
                    <ChevronRight className="size-4 text-muted/60 transition-colors group-hover:text-fg" aria-hidden />
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
