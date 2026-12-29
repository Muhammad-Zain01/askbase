import {Check, Circle, TriangleAlert, Wrench, X} from 'lucide-react';
import type {ReactNode} from 'react';
import type {Result} from '@/lib/api/evaluations';

function Row({icon, label, items}: {icon: ReactNode; label: string; items: string[]}) {
  if (!items.length) return null;
  return (
    <div className="flex gap-3 text-sm">
      <dt className="flex w-28 shrink-0 items-center gap-2 self-start font-medium [&_svg]:size-4 [&_svg]:shrink-0">{icon}{label}</dt>
      <dd className="min-w-0 wrap-anywhere">
        {items.length === 1 ? items[0] : <ul className="space-y-1">{items.map((item) => <li key={item}>{item}</li>)}</ul>}
      </dd>
    </div>
  );
}

/** The answer beside the good answer, in a few short lines. An empty line is left out. */
export function ResultGap({gap, tool}: {gap: NonNullable<Result['gap']>; /** What was wrong with the expected tool. */ tool: string[]}) {
  return (
    <dl className="space-y-2.5">
      <Row icon={<Check className="text-success" aria-hidden />} label="Did right" items={gap.right} />
      <Row icon={<Circle className="text-warning" aria-hidden />} label="Missed" items={gap.missed} />
      <Row icon={<X className="text-danger" aria-hidden />} label="Got wrong" items={gap.wrong} />
      <Row icon={<Wrench className="text-danger" aria-hidden />} label="Wrong tool" items={tool} />
      <Row icon={<TriangleAlert className="text-warning" aria-hidden />} label="Made up" items={gap.made_up} />
    </dl>
  );
}
