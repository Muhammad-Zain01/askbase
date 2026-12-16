import {MoreHorizontal, Trash2, Undo2} from 'lucide-react';
import type {Release} from '@/lib/api/releases';
import {releaseLabel} from './target';
import {formatDateTime, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

/** Every release still kept, newest first. The live one is marked; any other can be made live again from its menu. */
export function ReleasesTable({releases, onMakeLive, onDelete}: {
  releases: Release[];
  onMakeLive?: (release: Release) => void;
  onDelete?: (release: Release) => void;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader title="All releases" actions={<span className="text-xs tabular-nums text-muted">{pluralize(releases.length, 'release')} kept</span>} />
      <Table stack className="table-fixed" aria-label="Releases">
        <TableHead>
          <tr>
            <TableHeaderCell scope="col" className="@min-[56rem]:w-[27%]">Release</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-40">Published</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-20 text-right">Passages</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden @min-[42rem]:table-cell">Chat model</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden @min-[56rem]:table-cell">Embedding model</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden w-36 @min-[60rem]:table-cell">Retrieval</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-14">
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {releases.map((release) => (
            <TableRow key={release.number}>
              <TableCell className="whitespace-nowrap">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 whitespace-normal font-medium [overflow-wrap:anywhere]">{release.name || `Release ${release.number}`}</span>
                  {release.name ? <span className="text-xs text-muted">#{release.number}</span> : null}
                  {release.live ? <Badge tone="success" dot>Live</Badge> : null}
                </span>
              </TableCell>
              <TableCell data-label="Published" className="whitespace-nowrap text-xs tabular-nums text-muted">{formatDateTime(release.createdAt)}</TableCell>
              <TableCell data-label="Passages" className="text-right tabular-nums">{release.passageCount.toLocaleString('en-US')}</TableCell>
              <TableCell className="hidden truncate font-mono text-xs @min-[42rem]:table-cell" title={release.settings.chatModel}>{release.settings.chatModel}</TableCell>
              <TableCell className="hidden truncate font-mono text-xs @min-[56rem]:table-cell" title={release.settings.embeddingModel}>{release.settings.embeddingModel}</TableCell>
              <TableCell className="hidden truncate font-mono text-xs text-muted @min-[60rem]:table-cell">
                {release.settings.chunkSize}/{release.settings.chunkOverlap} · top {release.settings.topK}{release.settings.searchMode === 'hybrid' ? ' · hybrid' : ''}
              </TableCell>
              <TableCell>
                {release.live || !onMakeLive ? null : (
                  <Menu>
                    <MenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${releaseLabel(release)}`}>
                        <MoreHorizontal aria-hidden />
                      </Button>
                    </MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem onSelect={() => onMakeLive(release)}>
                        <Undo2 aria-hidden /> Make live
                      </MenuItem>
                      {onDelete && releases.length > 1 ? (
                        <MenuItem tone="danger" onSelect={() => onDelete(release)}>
                          <Trash2 aria-hidden /> Delete release
                        </MenuItem>
                      ) : null}
                    </MenuContent>
                  </Menu>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <CardFooter className="text-xs text-muted">Publishing keeps the newest releases and the live one. Retrieval shows chunk size/overlap and top K.</CardFooter>
    </Card>
  );
}
