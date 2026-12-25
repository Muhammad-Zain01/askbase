import type {LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import {RoundIcon} from '@/ui/round-icon';
import {Switch} from '@/ui/switch';

/** One tool of an app's page: its name, its limits and whether Draft chat can use it. */
export function ToolRow({icon: Icon, name, detail, badge, note, label, enabled, disabled, onToggle, children}: {
  icon?: LucideIcon;
  name: string;
  /** A few words, only where the name does not say it. */
  detail?: string;
  badge?: ReactNode;
  /** Something to know before using the switch. */
  note?: string;
  /** The switch's accessible name, which says whose tool it is. */
  label: string;
  enabled: boolean;
  disabled: boolean;
  onToggle: () => void;
  /** The tool's limits. They go below the name where there is no room beside it. */
  children?: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 px-2.5 py-3">
      {Icon && <RoundIcon><Icon /></RoundIcon>}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-40 text-sm">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium"><span className="wrap-anywhere">{name}</span>{badge}</div>
          {detail && <p className="text-xs text-muted wrap-anywhere">{detail}</p>}
          {note && <p className="text-xs text-warning">{note}</p>}
        </div>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
      <Switch checked={enabled} disabled={disabled} aria-label={label + ' in draft chat'} onClick={onToggle} />
    </li>
  );
}
