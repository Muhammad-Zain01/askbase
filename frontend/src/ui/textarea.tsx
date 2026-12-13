import type {TextareaHTMLAttributes} from 'react';
import {cn} from '@/lib/cn';
import {controlBox} from './input';

/** Several lines of text. Shows "120 / 280" under it when `maxLength` is set. */
export function Textarea({className, maxLength, value, ...props}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const length = typeof value === 'string' ? value.length : undefined;
  return (
    <div className={cn(controlBox, 'px-2.5 py-1.5', className)}>
      <textarea className="block min-h-16 w-full resize-y bg-transparent text-sm outline-none placeholder:text-muted/70" maxLength={maxLength} value={value} {...props} />
      {maxLength && length !== undefined ? (
        <p className="mt-1 text-right text-2xs tabular-nums text-muted">
          {length} / {maxLength}
        </p>
      ) : null}
    </div>
  );
}
