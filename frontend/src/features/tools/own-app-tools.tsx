import {Building2, CircleDollarSign, Database, ListChecks, StickyNote, Users, Wrench, type LucideIcon} from 'lucide-react';
import type {Connector} from '@/lib/api/tools';
import {toolMatches} from './tool-match';
import {ToolRow} from './tool-row';
import {NoMatchingTools} from './tool-search';

const ICONS: Record<string, LucideIcon> = {People: Users, Companies: Building2, Opportunities: CircleDollarSign, Tasks: ListChecks, Notes: StickyNote, 'Data tools': Database};

/** An app's own tools under the kind of record they work on. */
export function OwnAppTools({item, query = '', busy, onToggle}: {
  item: Connector;
  /** Shows only the tools that match. */
  query?: string;
  busy: boolean;
  onToggle: (name: string, enabled: boolean) => void;
}) {
  const shown = item.tools.filter((tool) => toolMatches(query, tool.label ?? tool.name, tool.description, tool.group));
  if (!shown.length) return <NoMatchingTools />;
  return (
    <div className="divide-y divide-border">
      {[...new Set(shown.map(({group}) => group ?? 'Tools'))].map((group) => (
        <section key={group} aria-label={`${item.name} ${group}`}>
          <h4 className="px-(--pad) pt-3 text-xs font-medium text-muted">{group}</h4>
          <ul>
            {shown.filter((tool) => (tool.group ?? 'Tools') === group).map((tool) => {
              const label = tool.label ?? tool.name;
              return (
                <ToolRow key={tool.name} icon={ICONS[group] ?? Wrench} name={label} detail={tool.description} label={`${item.name} ${label}`}
                  enabled={tool.enabled} disabled={busy} onToggle={() => onToggle(tool.name, !tool.enabled)} />
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
