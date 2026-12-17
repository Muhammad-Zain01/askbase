import type {HTMLAttributes, ReactNode} from 'react';
import {cva, type VariantProps} from 'class-variance-authority';
import {CircleAlert, CircleCheck, Info, TriangleAlert} from 'lucide-react';
import {cn} from '@/lib/cn';

const alertVariants = cva('flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm', {
  variants: {
    tone: {
      info: 'border-border bg-surface-alt',
      success: 'border-success/25 bg-success/6',
      warning: 'border-warning/30 bg-warning/7',
      danger: 'border-danger/25 bg-danger/6',
    },
  },
  defaultVariants: {tone: 'info'},
});

const ICONS = {info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert};
const ICON_COLOR = {info: 'text-muted', success: 'text-success', warning: 'text-warning', danger: 'text-danger'};

/** An inline message: a note, a success, a warning or a problem. `title` makes it two lines; `action` sits at the right. */
export function Alert({className, tone = 'info', title, action, children, ...props}: Omit<HTMLAttributes<HTMLDivElement>, 'title'> & VariantProps<typeof alertVariants> & {title?: ReactNode; action?: ReactNode}) {
  const Icon = ICONS[tone ?? 'info'];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn(alertVariants({tone}), className)} {...props}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', ICON_COLOR[tone ?? 'info'])} aria-hidden />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-medium">{title}</p> : null}
        <div className={cn(title && 'mt-0.5 text-xs text-muted')}>{children}</div>
      </div>
      {action ? <div className="-my-0.5 shrink-0 self-center">{action}</div> : null}
    </div>
  );
}
