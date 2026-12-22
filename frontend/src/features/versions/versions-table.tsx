import {Copy, MoreHorizontal, Pencil, Trash2} from 'lucide-react';
import type {Version} from '@/lib/api/versions';
import {versionLabel} from './target';
import {toolSummary} from './version-tools';
import {formatDateTime, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

/**
 * Every version still kept, newest first. The newest is marked. The row menu renames a version, saves it again as a
 * new version or deletes it; a version a channel serves or an evaluation targets cannot be deleted.
 */
export function VersionsTable({versions, onRename, onSave, onDelete}: {
  versions: Version[];
  onRename?: (version: Version) => void;
  onSave?: (version: Version) => void;
  onDelete?: (version: Version) => void;
}) {
  const manage = Boolean(onRename || onSave || onDelete);
  return (
    <Card className="overflow-hidden">
      <CardHeader title="All versions" actions={<span className="text-xs tabular-nums text-muted">{pluralize(versions.length, 'version')} kept</span>} />
      <Table stack className="table-fixed" aria-label="Versions">
        <TableHead>
          <tr>
            <TableHeaderCell scope="col" className="@min-[56rem]:w-[27%]">Version</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-40">Published</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-20 text-right">Passages</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden @min-[42rem]:table-cell">Chat model</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden @min-[56rem]:table-cell">Embedding model</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden w-36 @min-[60rem]:table-cell">Retrieval</TableHeaderCell>
            <TableHeaderCell scope="col">Tools</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-14">
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {versions.map((version, index) => (
            <TableRow key={version.number}>
              <TableCell className="whitespace-nowrap">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 whitespace-normal font-medium [overflow-wrap:anywhere]">{version.name}</span>
                  <span className="text-xs text-muted">#{version.number}</span>
                  {index === 0 ? <Badge tone="success" dot>Latest</Badge> : null}
                </span>
                {version.note ? <span className="mt-0.5 block whitespace-normal text-xs text-muted [overflow-wrap:anywhere]">{version.note}</span> : null}
                {version.snapshot !== version.number ? <span className="mt-0.5 block whitespace-normal text-xs text-muted">Knowledge from #{version.snapshot}</span> : null}
              </TableCell>
              <TableCell data-label="Published" className="whitespace-nowrap text-xs tabular-nums text-muted">{formatDateTime(version.createdAt)}</TableCell>
              <TableCell data-label="Passages" className="text-right tabular-nums">{version.passageCount.toLocaleString('en-US')}</TableCell>
              <TableCell className="hidden truncate font-mono text-xs @min-[42rem]:table-cell" title={version.settings.chatModel}>{version.settings.chatModel}</TableCell>
              <TableCell className="hidden truncate font-mono text-xs @min-[56rem]:table-cell" title={version.settings.embeddingModel}>{version.settings.embeddingModel}</TableCell>
              <TableCell className="hidden truncate font-mono text-xs text-muted @min-[60rem]:table-cell">
                {version.settings.chunkSize}/{version.settings.chunkOverlap} · top {version.settings.topK}
              </TableCell>
              <TableCell data-label="Tools">
                <span className="flex flex-wrap gap-1">
                  {toolSummary(version.tools).map((item) => <Badge key={item} tone="neutral" className="max-w-full" title={item}><span className="truncate">{item}</span></Badge>)}
                  {version.tools.web.length || version.tools.operations.length ? <span className="sr-only">, up to {version.tools.webCallLimit} web calls per answer</span> : null}
                </span>
              </TableCell>
              <TableCell>
                {!manage ? null : (
                  <Menu>
                    <MenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${versionLabel(version)}`}>
                        <MoreHorizontal aria-hidden />
                      </Button>
                    </MenuTrigger>
                    <MenuContent align="end">
                      {onRename ? <MenuItem onSelect={() => onRename(version)}><Pencil aria-hidden /> Rename</MenuItem> : null}
                      {onSave ? <MenuItem onSelect={() => onSave(version)}><Copy aria-hidden /> Save as new version</MenuItem> : null}
                      {onDelete ? (
                        <>
                          <MenuSeparator />
                          <MenuItem tone="danger" disabled={version.inUse || versions.length < 2} onSelect={() => onDelete(version)}>
                            <Trash2 aria-hidden /> Delete version
                          </MenuItem>
                          {version.inUse ? <MenuLabel className="max-w-56 whitespace-normal font-normal">In use by a channel or a running evaluation. Change the channel's version first.</MenuLabel> : null}
                          {!version.inUse && versions.length < 2 ? <MenuLabel className="max-w-56 whitespace-normal font-normal">Keep at least one version.</MenuLabel> : null}
                        </>
                      ) : null}
                    </MenuContent>
                  </Menu>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <CardFooter className="text-xs text-muted">Publishing or saving a version keeps the newest versions and any version in use. Chunks are passages of text. Overlap repeats characters between passages. Top K limits how many passages a search returns. Tools are frozen with each version and used by its published answers; evaluations read the knowledge only.</CardFooter>
    </Card>
  );
}
