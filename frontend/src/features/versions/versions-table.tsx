import {MoreHorizontal} from 'lucide-react';
import {Link} from 'react-router';
import type {Version} from '@/lib/api/versions';
import {versionLabel} from './target';
import {VersionActions} from './version-actions';
import {versionPath} from './version-path';
import {toolSummary} from './version-tools';
import {cn} from '@/lib/cn';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {RoundIcon} from '@/ui/round-icon';
import {Tile, TileHeader, TileTable} from '@/ui/tile';
import {TimeAgo} from '@/ui/time-ago';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

const SHOWN = 3;

/** The first few tools. The rest are a number, so a version with many stays one row high. */
function Tools({names}: {names: string[]}) {
  const rest = names.slice(SHOWN);
  return (
    <>
      {names.slice(0, SHOWN).map((name) => <Badge key={name} className="max-w-full" title={name}><span className="truncate">{name}</span></Badge>)}
      {rest.length > 0 && <Badge title={rest.join(', ')}><span aria-hidden>+{rest.length}</span><span className="sr-only">{rest.join(', ')}</span></Badge>}
      {names.length === 0 && <span className="text-muted">No tools</span>}
    </>
  );
}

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
              <TableCell className="min-w-56">
                <div className="flex min-w-0 items-center gap-3">
                  <RoundIcon className="text-xs font-semibold tabular-nums">#{version.number}</RoundIcon>
                  <div className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <Link to={versionPath(version.number)} className={cn(coversRow, 'font-medium wrap-anywhere')}>{version.name}</Link>
                      <span className="sr-only">#{version.number}</span>
                      {index === 0 ? <Badge tone="success" dot>Latest</Badge> : null}
                    </span>
                    {version.note ? <span className="block text-2xs text-muted wrap-anywhere">{version.note}</span> : null}
                    {version.snapshot !== version.number ? <span className="block text-2xs text-muted">Knowledge from #{version.snapshot}</span> : null}
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <span className="flex flex-wrap gap-1">
                  <Tools names={toolSummary(version.tools)} />
                  {version.tools.web.length || version.tools.operations.length ? <span className="sr-only">, up to {version.tools.webCallLimit} web calls per answer</span> : null}
                </span>
              </TableCell>
              <TableCell className="hidden max-w-60 truncate text-muted @min-[56rem]:table-cell" title={version.settings.chatModel}>{version.settings.chatModel}</TableCell>
              <TableCell className="text-right text-xs whitespace-nowrap text-muted"><TimeAgo at={version.createdAt} /></TableCell>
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
