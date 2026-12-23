import type {LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import {Switch} from '@/ui/switch';

/** One tool of a group: what it does, whether Draft chat can use it, and its own actions. */
export function ToolRow({icon: Icon, name, detail, badge, note, label, enabled, disabled, onToggle, actions, children}: {
  icon: LucideIcon;
  name: string;
  detail: string;
  badge?: ReactNode;
  /** Something to know before using the switch. */
  note?: string;
  /** The switch's accessible name, which says whose tool it is. */
  label: string;
  enabled: boolean;
  disabled: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className="px-(--pad) py-3">
      <div className="flex items-center gap-3">
        <Icon className="size-4 shrink-0 text-muted" aria-hidden />
        <div className="min-w-0 flex-1 text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium"><span className="[overflow-wrap:anywhere]">{name}</span>{badge}</div>
          <p className="text-xs text-muted [overflow-wrap:anywhere]">{detail}</p>
          {note && <p className="text-xs text-warning">{note}</p>}
        </div>
        <Switch checked={enabled} disabled={disabled} aria-label={label + ' in draft chat'} onClick={onToggle} />
        {actions}
      </div>
      {children}
    </li>
  );
}
