import {MoreHorizontal} from 'lucide-react';
import {Link} from 'react-router';
import type {Version} from '@/lib/api/versions';
import {versionLabel} from './target';
import {VersionActions} from './version-actions';
import {versionPath} from './version-path';
import {toolSummary} from './version-tools';
import {cn} from '@/lib/cn';
import {formatDateTime} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Tile, TileHeader, TileTable} from '@/ui/tile';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

/**
 * Every version still kept, newest first. The newest is marked. The name opens the version's page,
 * which holds the settings left out here. The row menu renames a version, saves it again as a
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
    <Tile>
      <TileHeader title="All versions" count={versions.length} />
      <TileTable><Table stack aria-label="Versions">
        <TableHead>
          <tr>
            <TableHeaderCell scope="col">Version</TableHeaderCell>
            <TableHeaderCell scope="col">Tools</TableHeaderCell>
            <TableHeaderCell scope="col" className="hidden @min-[56rem]:table-cell">Chat model</TableHeaderCell>
            <TableHeaderCell scope="col" className="text-right">Published</TableHeaderCell>
            {manage && <TableHeaderCell scope="col" className="w-14"><span className="sr-only">Actions</span></TableHeaderCell>}
          </tr>
        </TableHead>
        <TableBody>
          {versions.map((version, index) => (
            <TableRow key={version.number} opens className="relative">
              <TableCell className="min-w-48">
                <span className="flex flex-wrap items-center gap-x-2">
                  <span className="wrap-anywhere">
                    <Link to={versionPath(version.number)} className={cn(coversRow, 'font-medium')}>{version.name}</Link>
                    {' '}<span className="text-xs text-muted">#{version.number}</span>
                  </span>
                  {index === 0 ? <Badge tone="success" dot>Latest</Badge> : null}
                </span>
                {version.note ? <span className="block text-2xs text-muted wrap-anywhere">{version.note}</span> : null}
                {version.snapshot !== version.number ? <span className="block text-2xs text-muted">Knowledge from #{version.snapshot}</span> : null}
              </TableCell>
              <TableCell>
                <span className="flex flex-wrap gap-1">
                  {toolSummary(version.tools).map((item) => <Badge key={item} tone="neutral" className="max-w-full" title={item}><span className="truncate">{item}</span></Badge>)}
                  {version.tools.web.length || version.tools.operations.length ? <span className="sr-only">, up to {version.tools.webCallLimit} web calls per answer</span> : null}
                </span>
              </TableCell>
              <TableCell className="hidden max-w-60 truncate font-mono text-xs @min-[56rem]:table-cell" title={version.settings.chatModel}>{version.settings.chatModel}</TableCell>
              <TableCell className="text-right text-xs whitespace-nowrap text-muted">{formatDateTime(version.createdAt)}</TableCell>
              {manage && (
                <TableCell>
                  <VersionActions version={version} only={versions.length < 2} onRename={onRename} onSave={onSave} onDelete={onDelete}>
                    <Button variant="ghost" size="icon-sm" className="relative" aria-label={`Actions for ${versionLabel(version)}`}>
                      <MoreHorizontal aria-hidden />
                    </Button>
                  </VersionActions>
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table></TileTable>
    </Tile>
  );
}
