import type {Connector} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {Tile, TileHeader, TileList} from '@/ui/tile';
import {toolMatches} from './tool-match';
import {ToolRow} from './tool-row';
import {NoMatchingTools} from './no-matching-tools';

/** An app's own tools, one tile for each kind of record they work on. */
export function OwnAppTools({item, query = '', busy, onToggle}: {
  item: Connector;
  /** Shows only the tools that match. */
  query?: string;
  busy: boolean;
  onToggle: (name: string, enabled: boolean) => void;
}) {
  const shown = item.tools.filter((tool) => toolMatches(query, tool.label ?? tool.name, tool.description, tool.group));
  if (!shown.length) return <NoMatchingTools />;
  return [...new Set(shown.map(({group}) => group ?? 'Tools'))].map((group) => (
    <Tile key={group} aria-label={`${item.name} ${group}`}>
      <TileHeader title={group} />
      <TileList>
        {shown.filter((tool) => (tool.group ?? 'Tools') === group).map((tool) => {
          const label = tool.label ?? tool.name;
          return (
            <ToolRow key={tool.name} name={label} detail={item.tools.length === 1 ? tool.description : undefined} label={`${item.name} ${label}`}
              badge={tool.audience === 'optional' && <Badge>Visitors too</Badge>}
              enabled={tool.enabled} disabled={busy} onToggle={() => onToggle(tool.name, !tool.enabled)} />
          );
        })}
      </TileList>
    </Tile>
  ));
}
