import {MoreHorizontal, Undo2} from 'lucide-react';
import type {Release} from '@/lib/api/releases';
import {formatDateTime, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

/** Every release still kept, newest first. The live one is marked; any other can be made live again from its menu. */
export function ReleasesTable({releases, onMakeLive}: {releases: Release[]; onMakeLive?: (release: Release) => void}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader title="All releases" actions={<span className="text-xs tabular-nums text-muted">{pluralize(releases.length, 'release')} kept</span>} />
      <Table aria-label="Releases">
        <TableHead>
          <tr>
            <TableHeaderCell scope="col">Release</TableHeaderCell>
            <TableHeaderCell scope="col">Published</TableHeaderCell>
            <TableHeaderCell scope="col" className="text-right">Passages</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden @2xl:table-cell">Chat model</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden @3xl:table-cell">Embedding model</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden @xl:table-cell">Retrieval</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-10">
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {releases.map((release) => (
            <TableRow key={release.number}>
              <TableCell className="whitespace-nowrap">
                <span className="flex items-center gap-2">
                  <span className="font-mono text-xs font-medium">Release {release.number}</span>
                  {release.live ? <Badge tone="success" dot>Live</Badge> : null}
                </span>
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs tabular-nums text-muted">{formatDateTime(release.createdAt)}</TableCell>
              <TableCell className="text-right tabular-nums">{release.passageCount.toLocaleString('en-US')}</TableCell>
              <TableCell className="hidden max-w-56 truncate font-mono text-xs @2xl:table-cell" title={release.settings.chatModel}>{release.settings.chatModel}</TableCell>
              <TableCell className="hidden max-w-56 truncate font-mono text-xs @3xl:table-cell" title={release.settings.embeddingModel}>{release.settings.embeddingModel}</TableCell>
              <TableCell className="hidden whitespace-nowrap font-mono text-xs text-muted @xl:table-cell">
                {release.settings.chunkSize}/{release.settings.chunkOverlap} · top {release.settings.topK}
              </TableCell>
              <TableCell>
                {release.live || !onMakeLive ? null : (
                  <Menu>
                    <MenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for release ${release.number}`}>
                        <MoreHorizontal aria-hidden />
                      </Button>
                    </MenuTrigger>
                    <MenuContent align="end">
                      <MenuItem onSelect={() => onMakeLive(release)}>
                        <Undo2 aria-hidden /> Make live
                      </MenuItem>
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
