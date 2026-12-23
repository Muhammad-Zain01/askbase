import {Building2, CircleDollarSign, ListChecks, StickyNote, Users, Wrench, type LucideIcon} from 'lucide-react';
import {Badge} from '@/ui/badge';
import {Checkbox} from '@/ui/checkbox';
import type {Connector} from '@/lib/api/tools';
import {ToolRow} from './tool-row';

const ICONS: Record<string, LucideIcon> = {People: Users, Companies: Building2, Opportunities: CircleDollarSign, Tasks: ListChecks, Notes: StickyNote};

/** An app's own tools under the kind of record they work on. */
export function OwnAppTools({item, busy, onToggle, onVisitors}: {
  item: Connector;
  busy: boolean;
  onToggle: (name: string, enabled: boolean) => void;
  /** Lets an administrator open a tool to visitors. Without it the choice is only shown. */
  onVisitors?: (name: string, allowed: boolean) => void;
}) {
  return (
    <div className="divide-y divide-border">
      {[...new Set(item.tools.map(({group}) => group ?? 'Tools'))].map((group) => (
        <section key={group} aria-label={`${item.name} ${group}`}>
          <h4 className="px-(--pad) pt-3 text-xs font-medium text-muted">{group}</h4>
          <ul>
            {item.tools.filter((tool) => (tool.group ?? 'Tools') === group).map((tool) => {
              const label = tool.label ?? tool.name;
              return (
                <ToolRow key={tool.name} icon={ICONS[group] ?? Wrench} name={label} detail={tool.description} label={`${item.name} ${label}`}
                  enabled={tool.enabled} disabled={busy} onToggle={() => onToggle(tool.name, !tool.enabled)}
                  badge={!onVisitors && tool.visitors && <Badge>Visitors allowed</Badge>}>
                  {onVisitors && tool.audience === 'optional' && (
                    <label className="mt-2 ml-7 flex items-start gap-2 text-xs">
                      <Checkbox className="mt-px" checked={!!tool.visitors} disabled={busy} onCheckedChange={(next) => onVisitors(tool.name, next === true)} />
                      <span>Allow visitors <span className="block text-muted">Anyone on your public channels can add a person when the version they talk to has this tool. This applies at once.</span></span>
                    </label>
                  )}
                </ToolRow>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
