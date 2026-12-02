import {CircleAlert, CircleCheck, LoaderCircle} from 'lucide-react';
import type {AttemptStatus, IngestionAttempt} from '@/lib/api';
import {cn} from '@/lib/cn';
import {formatDateTime, formatDuration} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {ATTEMPT_STATUS} from './document-status';

const ICON: Record<AttemptStatus, {icon: typeof CircleCheck; className: string}> = {
  processing: {icon: LoaderCircle, className: 'animate-spin text-primary'},
  succeeded: {icon: CircleCheck, className: 'text-success'},
  failed: {icon: CircleAlert, className: 'text-danger'},
};

/** Each try at indexing a document, newest first, as a timeline. */
export function AttemptList({attempts}: {attempts: IngestionAttempt[]}) {
  return (
    <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-px before:bg-border">
      {[...attempts].reverse().map((attempt) => {
        const {icon: Icon, className} = ICON[attempt.status];
        const {label, tone} = ATTEMPT_STATUS[attempt.status];
        const duration = formatDuration(attempt.startedAt, attempt.finishedAt);
        return (
          <li key={attempt.id} className="relative flex gap-3">
            <span className="relative z-10 mt-0.5 grid size-[15px] place-items-center rounded-full bg-surface">
              <Icon className={cn('size-[15px]', className)} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium">Attempt {attempt.attemptNumber}</p>
                <Badge tone={tone}>{label}</Badge>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                Started {formatDateTime(attempt.startedAt)}
                {duration ? ` · took ${duration}` : attempt.status === 'processing' ? ' · still running' : null}
              </p>
              {attempt.error ? <p className="mt-1.5 rounded-md bg-danger/8 px-2.5 py-1.5 text-xs text-danger">{attempt.error}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
