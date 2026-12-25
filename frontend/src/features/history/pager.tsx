import {Button} from '@/ui/button';
import {TileFooter} from '@/ui/tile';
import {pluralize} from '@/lib/format';

/** The footer of a paged table: which rows are showing and Previous / Next. Renders nothing for a single short page. */
export function Pager({offset, pageSize, shown, total, noun, busy = false, onPage}: {
  offset: number;
  pageSize: number;
  shown: number;
  total: number;
  noun: string;
  busy?: boolean;
  onPage: (offset: number) => void;
}) {
  if (offset === 0 && total <= pageSize) return null;
  return (
    <TileFooter className="relative mt-(--pad) justify-between">
      <span aria-live="polite" className="text-xs tabular-nums text-muted">
        {busy ? 'Loading…' : `${offset + 1}–${offset + shown} of ${pluralize(total, noun)}`}
      </span>
      <div className="flex gap-1.5">
        <Button variant="outline" size="sm" disabled={busy || offset === 0} onClick={() => onPage(Math.max(0, offset - pageSize))}>Previous</Button>
        <Button variant="outline" size="sm" disabled={busy || offset + pageSize >= total} onClick={() => onPage(offset + pageSize)}>Next</Button>
      </div>
    </TileFooter>
  );
}
