import {ChevronRight, FileText, Globe, Trash2} from 'lucide-react';
import {cn} from '@/lib/cn';
import {isWebsiteActive} from '@/lib/api/sources';
import {formatBytes, formatDateTime, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {Tooltip} from '@/ui/tooltip';
import {DOCUMENT_STATUS} from '@/features/documents/document-status';
import {WEBSITE_MODE, WEBSITE_STATUS} from './source-status';
import {sourceName, type SourceRow} from './source-list';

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
          <TableHeaderCell className="hidden @xl:table-cell">Status</TableHeaderCell>
          <TableHeaderCell className="hidden @2xl:table-cell">Indexed</TableHeaderCell>
          <TableHeaderCell className="hidden @4xl:table-cell">Added</TableHeaderCell>
          <TableHeaderCell className="w-8" aria-label="Actions" />
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => {
          const website = row.kind === 'website';
          const label = sourceName(row);
          const status = website ? WEBSITE_STATUS[row.value.status] : DOCUMENT_STATUS[row.value.status];
          const error = website ? row.value.error : row.value.lastError;
          const busy = website ? isWebsiteActive(row.value) : row.value.status === 'processing';
          const pdf = !website && /\.pdf$/i.test(label);
          const format = pdf ? 'PDF' : /\.(md|markdown)$/i.test(label) ? 'Markdown' : 'Text';
          const detail = website ? WEBSITE_MODE[row.value.mode] : `${format} · ${formatBytes(row.value.sizeBytes)}`;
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
              <TableCell className="w-full max-w-0 py-3.5 pr-0 @xl:pr-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-md',
                    website ? 'bg-primary/9 text-primary' : pdf ? 'bg-danger/8 text-danger' : 'bg-surface-alt text-muted')}>
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(row);
                      }}
                      className="focus-ring block max-w-full truncate rounded-sm text-left font-medium group-hover:text-primary"
                      title={label}
                    >
                      {label}
                    </button>
                    <p className="truncate text-xs text-muted">
                      {detail}
                      <span className="@2xl:hidden"> · {indexed}</span>
                    </p>
                    <div className="mt-1 @xl:hidden">{badge}{error && <p className="mt-1 text-xs wrap-anywhere text-danger">{error}</p>}</div>
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden whitespace-nowrap @xl:table-cell">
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
              <TableCell className="hidden whitespace-nowrap @2xl:table-cell">{indexed}</TableCell>
              <TableCell className="hidden whitespace-nowrap text-muted @4xl:table-cell">
                {formatDateTime(website ? row.value.created_at : row.value.createdAt)}
              </TableCell>
              <TableCell>
                <div className="flex items-center justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="hover:text-danger"
                    disabled={busy}
                    aria-label={`Delete ${label}`}
                    title="Delete source"
                    onClick={(event) => {
                      event.stopPropagation();
                      onDelete(row);
                    }}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                  <ChevronRight className="hidden size-4 shrink-0 text-muted/60 transition-colors group-hover:text-primary @xl:block" aria-hidden />
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
