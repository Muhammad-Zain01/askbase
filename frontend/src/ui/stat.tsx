import type {ReactNode} from 'react';
import {Card} from './card';

/** One headline number with its label. */
export function Stat({label, value, icon, className}: {label: string; value: ReactNode; icon?: ReactNode; className?: string}) {
  return (
    <Card className={className}>
      <div className="space-y-2 p-(--pad)">
        <div className="flex items-center justify-between text-muted [&_svg]:size-4">
          <span className="text-xs font-medium">{label}</span>
          {icon}
        </div>
        <p className="truncate font-heading text-2xl font-semibold tracking-[-0.02em] tabular-nums">{value}</p>
      </div>
    </Card>
  );
}
