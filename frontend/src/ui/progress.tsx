import {cn} from '@/lib/cn';

const TONE = {primary: 'bg-primary', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger', /** On a coloured tile. */ inverse: 'bg-primary-text'} as const;

/** A flat bar showing how far along something is (0 to 100). */
export function Progress({value, className, label, tone = 'primary'}: {value: number; className?: string; label?: string; tone?: keyof typeof TONE}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100} aria-label={label} className={cn('h-2 w-full overflow-hidden rounded-full bg-fg/8', className)}>
      <div className={cn('h-full rounded-full transition-[width] duration-300', TONE[tone])} style={{width: `${clamped}%`}} />
    </div>
  );
}
