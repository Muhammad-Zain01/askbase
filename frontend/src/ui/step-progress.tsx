import {Check} from 'lucide-react';
import {cn} from '@/lib/cn';

/** Where someone is in a setup that takes more than one screen. */
export function StepProgress({steps, current}: {steps: readonly string[]; current: number}) {
  return (
    <ol aria-label="Setup steps" ref={(list) => list?.scrollIntoView({block: 'nearest'})} className="flex flex-wrap gap-x-5 gap-y-2">
      {steps.map((label, index) => (
        <li key={label} aria-current={index === current ? 'step' : undefined} className={cn('flex items-center gap-2 text-xs', index === current ? 'font-medium text-primary' : 'text-muted')}>
          <span aria-hidden className={cn('grid size-6 place-items-center rounded-full border text-2xs font-semibold tabular-nums',
            index === current ? 'border-primary bg-primary text-primary-text' : index < current ? 'border-primary/30 bg-primary/8 text-primary' : 'border-border')}>
            {index < current ? <Check className="size-3.5" /> : index + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}
