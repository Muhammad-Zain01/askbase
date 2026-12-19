import {ExternalLink, FileText, Globe, MoreHorizontal, Trash2} from 'lucide-react';
import {cn} from '@/lib/cn';
import {isWebsiteActive} from '@/lib/api/sources';
import {formatBytes, formatDateTime, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {Tooltip} from '@/ui/tooltip';
import {DOCUMENT_STATUS} from '@/features/documents/document-status';
import {WEBSITE_MODE, WEBSITE_STATUS} from './source-status';
import {sourceName, type SourceRow} from './source-list';

/** One line per source: name, type, status, passages and date. The row opens it; the menu holds the other commands. */
export function SourcesTable({
  rows,
  onOpen,
  onDelete,
}: {
  rows: SourceRow[];
  onOpen: (row: SourceRow) => void;
  onDelete: (row: SourceRow) => void;
}) {
  return (
    <Table aria-label="Sources">
      <TableHead>
        <tr>
          <TableHeaderCell>Source</TableHeaderCell>
          <TableHeaderCell className="hidden @2xl:table-cell">Type</TableHeaderCell>
          <TableHeaderCell>Status</TableHeaderCell>
          <TableHeaderCell className="hidden text-right @xl:table-cell">Indexed</TableHeaderCell>
          <TableHeaderCell className="hidden whitespace-nowrap @3xl:table-cell">Added</TableHeaderCell>
          <TableHeaderCell className="w-10" aria-label="Actions" />
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => {
          const website = row.kind === 'website';
          const label = sourceName(row);
          const status = website ? WEBSITE_STATUS[row.value.status] : DOCUMENT_STATUS[row.value.status];
          const error = website ? row.value.error : row.value.lastError;
          const busy = website ? isWebsiteActive(row.value) : row.value.status === 'processing';
          const format = /\.pdf$/i.test(label) ? 'PDF' : /\.docx$/i.test(label) ? 'Word' : /\.(md|markdown)$/i.test(label) ? 'Markdown' : 'Text';
          const type = website ? WEBSITE_MODE[row.value.mode] : `${format} · ${formatBytes(row.value.sizeBytes)}`;
          const indexed = website
            ? `${row.value.indexed_count} of ${pluralize(row.value.page_count, 'page')}`
            : pluralize(row.value.chunkCount, 'passage');
          const badge = (
            <Badge tone={status.tone} dot>
              {status.label}
            </Badge>
          );
          const Icon = website ? Globe : FileText;
          return (
            <TableRow key={`${row.kind}:${row.value.id}`} onClick={() => onOpen(row)} className="group">
              <TableCell className="w-full max-w-0">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Icon className="size-4 shrink-0 text-muted" aria-hidden />
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(row);
                    }}
                    className={cn('focus-ring min-w-0 truncate rounded-sm text-left font-medium group-hover:underline', website && 'font-mono text-xs')}
                    title={label}
                  >
                    {label}
                  </button>
                </div>
              </TableCell>
              <TableCell className="hidden whitespace-nowrap text-xs text-muted @2xl:table-cell">{type}</TableCell>
              <TableCell className="whitespace-nowrap">
                {error ? (
                  <Tooltip label={error}>
                    <span tabIndex={0} className="focus-ring inline-flex rounded-sm">
                      {badge}
                    </span>
                  </Tooltip>
                ) : (
                  badge
                )}
              </TableCell>
              <TableCell className="hidden whitespace-nowrap text-right tabular-nums @xl:table-cell">{indexed}</TableCell>
              <TableCell className="hidden whitespace-nowrap text-xs tabular-nums text-muted @3xl:table-cell">
                {formatDateTime(website ? row.value.created_at : row.value.createdAt)}
              </TableCell>
              <TableCell>
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${label}`} onClick={(event) => event.stopPropagation()}>
                      <MoreHorizontal aria-hidden />
                    </Button>
                  </MenuTrigger>
                  <MenuContent align="end" onClick={(event) => event.stopPropagation()}>
                    <MenuItem onSelect={() => onOpen(row)}>
                      <ExternalLink aria-hidden /> {website ? 'Open pages' : 'View details'}
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem tone="danger" disabled={busy} onSelect={() => onDelete(row)}>
                      <Trash2 aria-hidden /> Delete {website ? 'website' : 'document'}
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
