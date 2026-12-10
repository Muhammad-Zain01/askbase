import {Undo2} from 'lucide-react';
import type {Release} from '@/lib/api/releases';
import {formatDateTime, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

/** Every release still kept, newest first. The live one is marked; any other can be made live again. */
export function ReleasesTable({releases, onMakeLive}: {releases: Release[]; onMakeLive?: (release: Release) => void}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs [--pad:1rem] sm:[--pad:1.25rem]">
      <Table aria-label="Releases" className="min-w-[680px]">
        <TableHead>
          <tr>
            <TableHeaderCell scope="col">Release</TableHeaderCell>
            <TableHeaderCell scope="col">Published</TableHeaderCell>
            <TableHeaderCell scope="col">Passages</TableHeaderCell>
            <TableHeaderCell scope="col">Answers with</TableHeaderCell>
            <TableHeaderCell scope="col">Status</TableHeaderCell>
            <TableHeaderCell scope="col">
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {releases.map((release) => (
            <TableRow key={release.number}>
              <TableCell className="font-medium">Release {release.number}</TableCell>
              <TableCell className="whitespace-nowrap text-muted">{formatDateTime(release.createdAt)}</TableCell>
              <TableCell className="tabular-nums">{release.passageCount}</TableCell>
              <TableCell>
                <span className="block max-w-64 truncate">{release.settings.chatModel}</span>
                <span className="block max-w-64 truncate text-xs text-muted">
                  {release.settings.embeddingModel} · {release.settings.chunkSize} chars, {release.settings.chunkOverlap} overlap · top {release.settings.topK}
                </span>
              </TableCell>
              <TableCell>{release.live ? <Badge tone="success" dot>Live</Badge> : <span className="text-muted">—</span>}</TableCell>
              <TableCell className="text-right">
                {release.live || !onMakeLive ? null : (
                  <Button variant="outline" size="sm" onClick={() => onMakeLive(release)}>
                    <Undo2 aria-hidden />
                    Make live
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="border-t border-border px-(--pad) py-2.5 text-xs text-muted">{pluralize(releases.length, 'release')} kept. The newest releases and the live one are kept; older ones are removed when you publish.</p>
    </div>
  );
}
