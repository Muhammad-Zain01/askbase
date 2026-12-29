import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {cn} from '@/lib/cn';
import {coversRow} from '@/ui/table';

/** One tool or app of the Tools page. The whole card opens its page. `control` comes before the link that covers the card,
 * so it is raised above it: without that, a click on the switch opens the page. */
export function ToolCard({icon, name, detail, to, badge, control, menu, children}: {
  icon: ReactNode;
  name: string;
  detail: string;
  to?: string;
  badge?: ReactNode;
  /** The switch, or how many tools are on. */
  control: ReactNode;
  /** What else an admin can do with it. */
  menu?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <li className={cn('relative isolate flex min-w-0 flex-col gap-3 rounded-xl bg-surface p-(--pad) [--pad:14px] md:[--pad:18px]',
      to && 'transition-shadow focus-within:shadow-pop hover:shadow-pop')}>
      <div className="flex items-center justify-between gap-3">
        {icon}
        <div className="relative z-1 flex items-center gap-1">{control}{menu}</div>
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium wrap-anywhere">
          {to ? <Link to={to} className={cn(coversRow, 'after:rounded-xl')}>{name}</Link> : name}
          {badge}
        </div>
        <p className="line-clamp-2 text-xs text-muted wrap-anywhere">{detail}</p>
      </div>
      {children && <div className="relative">{children}</div>}
    </li>
  );
}
