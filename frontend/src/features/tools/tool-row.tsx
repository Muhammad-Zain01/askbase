import type {LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {Switch} from '@/ui/switch';

/** One tool of a group: what it does, whether Draft chat can use it, and its own actions. */
export function ToolRow({icon: Icon, tile, name, detail, badge, note, label, enabled, disabled, onToggle, actions, children}: {
  icon: LucideIcon;
  /** Draws the icon in a tile the size of an app's logo, for a list that also has apps. */
  tile?: boolean;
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
    <li className={cn('px-(--pad)', tile ? 'py-3.5' : 'py-3')}>
      <div className={cn('flex items-center', tile ? 'gap-3.5' : 'gap-3')}>
        {tile
          ? <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/8 text-primary" aria-hidden><Icon className="size-5" /></span>
          : <Icon className="size-4 shrink-0 text-muted" aria-hidden />}
        <div className="min-w-0 flex-1 text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium"><span className="[overflow-wrap:anywhere]">{name}</span>{badge}</div>
          <p className={cn('text-xs text-muted [overflow-wrap:anywhere]', tile && 'mt-0.5')}>{detail}</p>
          {note && <p className="text-xs text-warning">{note}</p>}
        </div>
        <Switch checked={enabled} disabled={disabled} aria-label={label + ' in draft chat'} onClick={onToggle} />
        {actions}
      </div>
      {children}
    </li>
  );
}
