import {useId, type ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {InfoTip} from '@/ui/info-tip';

/**
 * One line of a settings card: the name and a short description on the left (about a third), the control on the right.
 * It takes the same props as <Field>, so the control gets its id and the linked help or error text. Stack rows inside a
 * card with `divide-y divide-border`.
 */
export function SettingsRow({label, hint, info, error, optional, className, children}: {
  label: string;
  hint?: ReactNode;
  info?: ReactNode;
  error?: string;
  optional?: boolean;
  className?: string;
  children: (props: {id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean}) => ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('grid gap-x-8 gap-y-2 px-(--pad) py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]', className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-1 text-sm font-medium">
          <label htmlFor={id}>{label}</label>
          {optional ? <span className="text-xs font-normal text-muted">Optional</span> : null}
          {info ? <InfoTip label={label}>{info}</InfoTip> : null}
        </div>
        {hint ? <p id={hintId} className="mt-0.5 text-xs text-muted">{hint}</p> : null}
      </div>
      <div className="min-w-0 space-y-1.5">
        {children({id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined})}
        {error ? <p id={errorId} className="text-xs text-danger">{error}</p> : null}
      </div>
    </div>
  );
}
