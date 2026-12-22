import type {ComponentPropsWithRef, CSSProperties} from 'react';
import {cn} from '@/lib/cn';

export interface SliderProps extends Omit<ComponentPropsWithRef<'input'>, 'type' | 'value' | 'onChange'> {
  min?: number;
  max: number;
  value: number;
  /** What the value reads as, such as "16 px". Shown beside the track and announced. */
  text: string;
  onValueChange: (value: number) => void;
}

/** A whole number chosen by feel, with its value beside it. */
export function Slider({min = 0, max, value, text, onValueChange, className, ...props}: SliderProps) {
  const filled = `${((value - min) / (max - min)) * 100}%`;
  return (
    <div className={cn('flex h-(--control-h) items-center gap-3', className)}>
      <input type="range" className="slider" min={min} max={max} value={value} aria-valuetext={text}
        style={{'--filled': filled} as CSSProperties} onChange={(event) => onValueChange(event.target.valueAsNumber)} {...props} />
      <span aria-hidden className="w-12 shrink-0 text-right text-xs text-muted tabular-nums">{text}</span>
    </div>
  );
}
