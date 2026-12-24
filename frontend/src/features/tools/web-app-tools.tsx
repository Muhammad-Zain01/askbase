import type {Integration, ToolCatalog, WebLimits, WebTool} from '@/lib/api/tools';
import {OperationLimits} from './operation-limits';
import {toolMatches} from './tool-match';
import {ToolRow} from './tool-row';
import {NoMatchingTools} from './tool-search';
import {appTools, newsUnavailable} from './web-tools';

/** Every tool of one web app. A tool that another app serves now says so before it is moved here. */
export function WebAppTools({catalog, item, query = '', busy, onAssign, onLimits}: {
  catalog: ToolCatalog;
  item: Integration;
  /** Shows only the tools that match. */
  query?: string;
  busy: boolean;
  onAssign: (tool: WebTool, provider: string | null) => void;
  /** Shows the limits of the tools that are on. */
  onLimits: (limits: WebLimits) => void;
}) {
  const shown = appTools(item).filter(({name, detail}) => toolMatches(query, name, detail));
  if (!shown.length) return <NoMatchingTools />;
  return (
    <ul className="divide-y divide-border">
      {shown.map(({id, name, detail, icon}) => {
        const on = catalog[id] === item.id;
        const other = on ? undefined : catalog.integrations.find((app) => app.id === catalog[id]);
        const blocked = id === 'search_news' && newsUnavailable(item);
        return (
          <ToolRow key={id} icon={icon} name={name} detail={detail} label={`${item.name} ${name}`} enabled={on}
            disabled={busy || !item.verified || (blocked && !on)}
            note={blocked ? 'Context.dev news supports up to three allowed websites.' : other ? `On in ${other.name}. Turning it on here replaces that.` : undefined}
            onToggle={() => onAssign(id, on ? null : item.id)}>
            {on && <OperationLimits maxima={item.maxima} capability={id} provider={item.id} limits={item.limits} change={onLimits} busy={busy} />}
          </ToolRow>
        );
      })}
    </ul>
  );
}
