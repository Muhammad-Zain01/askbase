import {useState, type ReactNode} from 'react';
import {cn} from '@/lib/cn';

const CLAMP_FROM = 280;

/** One retrieved or cited passage: a header line (rank, source, score), optional badges, and text clamped with "Show more". */
export function PassageCard({header, badges, text}: {header: ReactNode; badges?: ReactNode; text: string}) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > CLAMP_FROM;
  return (
    <li className="space-y-1.5 rounded-md border border-border px-2.5 py-2">
      <div className="flex min-w-0 items-center gap-1.5 text-xs">{header}</div>
      {badges ? <div className="flex flex-wrap gap-1">{badges}</div> : null}
      <p className={cn('whitespace-pre-wrap wrap-anywhere text-xs leading-relaxed', long && !expanded && 'line-clamp-4')}>{text}</p>
      {long ? (
        <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded} className="focus-ring rounded-sm text-2xs font-medium text-fg underline decoration-fg/30 underline-offset-2 hover:decoration-fg">
          {expanded ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </li>
  );
}

/** A small mono badge for a rank or score. */
export function MonoBadge({children, className}: {children: ReactNode; className?: string}) {
  return <span className={cn('shrink-0 rounded-sm border border-border bg-fg/[0.04] px-1 font-mono text-2xs tabular-nums text-muted', className)}>{children}</span>;
}
