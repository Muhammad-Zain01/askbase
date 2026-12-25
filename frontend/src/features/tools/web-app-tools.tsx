import type {Integration, ToolCatalog, WebLimits, WebTool} from '@/lib/api/tools';
import {Tile, TileHeader, TileList} from '@/ui/tile';
import {OperationLimits} from './operation-limits';
import {ToolRow} from './tool-row';
import {appTools, newsUnavailable} from './web-tools';

/** Every tool of one web app. A tool that another app serves now says so before it is moved here. */
export function WebAppTools({catalog, item, busy, onAssign, onLimits}: {
  catalog: ToolCatalog;
  item: Integration;
  busy: boolean;
  onAssign: (tool: WebTool, provider: string | null) => void;
  /** Shows the limits of the tools that are on. */
  onLimits: (limits: WebLimits) => void;
}) {
  return (['Search', 'Websites'] as const).map((group) => (
    <Tile key={group} aria-label={group}>
      <TileHeader title={group} />
      <TileList>
        {appTools(item).filter((tool) => tool.group === group).map(({id, name, detail, icon}) => {
          const on = catalog[id] === item.id;
          const other = on ? undefined : catalog.integrations.find((app) => app.id === catalog[id]);
          const blocked = id === 'search_news' && newsUnavailable(item);
          return (
            <ToolRow key={id} icon={icon} name={name} detail={detail} label={`${item.name} ${name}`} enabled={on}
              disabled={busy || !item.verified || (blocked && !on)}
              note={blocked ? 'Works with up to three allowed websites' : other && item.verified ? `Turning it on takes it from ${other.name}` : undefined}
              onToggle={() => onAssign(id, on ? null : item.id)}>
              {on && <OperationLimits maxima={item.maxima} capability={id} provider={item.id} limits={item.limits} change={onLimits} busy={busy} />}
            </ToolRow>
          );
        })}
      </TileList>
    </Tile>
  ));
}
