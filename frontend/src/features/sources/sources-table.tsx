import {ChevronRight, FileText, Globe, Trash2} from 'lucide-react';
import type {DocumentRecord} from '@/lib/api';
import {isWebsiteActive, type WebsiteSource} from '@/lib/api/sources';
import {formatBytes, formatDateTime, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {Tooltip} from '@/ui/tooltip';
import {DOCUMENT_STATUS} from '@/features/documents/document-status';
import {WEBSITE_MODE, WEBSITE_STATUS} from './source-status';

export type SourceRow = {kind: 'document'; value: DocumentRecord} | {kind: 'website'; value: WebsiteSource};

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
    <Table>
      <TableHead>
        <tr>
          <TableHeaderCell>Source</TableHeaderCell>
          <TableHeaderCell className="hidden sm:table-cell">Type</TableHeaderCell>
          <TableHeaderCell>Status</TableHeaderCell>
          <TableHeaderCell className="hidden md:table-cell">Indexed</TableHeaderCell>
          <TableHeaderCell className="hidden lg:table-cell">Added</TableHeaderCell>
          <TableHeaderCell className="w-8" aria-label="Actions" />
        </tr>
      </TableHead>
      <TableBody>
        {rows.map((row) => {
          const website = row.kind === 'website';
          const label = website ? row.value.url : row.value.filename;
          const status = website ? WEBSITE_STATUS[row.value.status] : DOCUMENT_STATUS[row.value.status];
          const error = website ? row.value.error : row.value.lastError;
          const busy = website ? isWebsiteActive(row.value) : row.value.status === 'processing';
          const detail = website ? WEBSITE_MODE[row.value.mode] : formatBytes(row.value.sizeBytes);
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
              <TableCell className="w-full max-w-0 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Icon className="size-4 shrink-0 text-muted" aria-hidden />
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onOpen(row);
                      }}
                      className="focus-ring block max-w-full truncate rounded-sm text-left font-medium"
                      title={label}
                    >
                      {label}
                    </button>
                    <p className="truncate text-xs text-muted">
                      {detail}
                      <span className="md:hidden"> · {indexed}</span>
                    </p>
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden sm:table-cell">{website ? 'Website' : 'Document'}</TableCell>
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
              <TableCell className="hidden whitespace-nowrap md:table-cell">{indexed}</TableCell>
              <TableCell className="hidden whitespace-nowrap text-muted lg:table-cell">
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
                  <ChevronRight className="size-4 shrink-0 text-muted/60 transition-colors group-hover:text-fg" aria-hidden />
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
