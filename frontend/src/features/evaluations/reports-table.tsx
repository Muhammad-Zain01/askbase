import {Ellipsis, Trash2} from 'lucide-react';
import {targetLabel} from '@/features/versions/target';
import type {Run} from '@/lib/api/evaluations';
import {cn} from '@/lib/cn';
import {formatDateTime} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {isJobActive} from './jobs';
import {RUN_STATUS, runSummary} from './labels';

/** Every saved report, newest first. What was tested opens the report and covers the row. */
export function ReportsTable({runs, onOpen, onDelete}: {runs: Run[]; onOpen: (run: Run) => void; onDelete: (run: Run) => void}) {
  return (
    <Table stack>
      <TableHead>
        <tr>
          <TableHeaderCell>Tested</TableHeaderCell>
          <TableHeaderCell>Result</TableHeaderCell>
          <TableHeaderCell>State</TableHeaderCell>
          <TableHeaderCell>Date</TableHeaderCell>
          <TableHeaderCell className="w-10" aria-label="Actions" />
        </tr>
      </TableHead>
      <TableBody>
        {runs.map((run) => {
          const {label, tone} = RUN_STATUS[run.status];
          const started = formatDateTime(run.created_at);
          return (
            <TableRow key={run.id} opens className="relative">
              <TableCell className="w-full">
                <button type="button" onClick={() => onOpen(run)} className={cn(coversRow, 'text-left font-medium')}>{targetLabel(run.target)}</button>
              </TableCell>
              <TableCell data-label="Result" className="whitespace-nowrap tabular-nums">{runSummary(run)}</TableCell>
              <TableCell data-label="State" className="whitespace-nowrap"><Badge tone={tone} dot>{label}</Badge></TableCell>
              <TableCell data-label="Date" className="whitespace-nowrap text-muted tabular-nums">{started}</TableCell>
              <TableCell>
                {isJobActive(run) ? null : (
                  <div className="relative flex justify-end">
                    <Menu>
                      <MenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`Actions for the report from ${started}`}><Ellipsis aria-hidden /></Button>
                      </MenuTrigger>
                      <MenuContent align="end">
                        <MenuItem tone="danger" onSelect={() => onDelete(run)}><Trash2 aria-hidden />Delete report</MenuItem>
                      </MenuContent>
                    </Menu>
                  </div>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
