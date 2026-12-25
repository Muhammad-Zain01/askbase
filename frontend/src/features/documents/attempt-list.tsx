import {CircleAlert, CircleCheck, LoaderCircle} from 'lucide-react';
import type {AttemptStatus, IngestionAttempt} from '@/lib/api';
import {formatDateTime, formatDuration} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {RoundIcon} from '@/ui/round-icon';
import {ATTEMPT_STATUS} from './document-status';

const ICON: Record<AttemptStatus, {icon: typeof CircleCheck; className: string}> = {
  processing: {icon: LoaderCircle, className: 'animate-spin text-muted'},
  succeeded: {icon: CircleCheck, className: 'text-success'},
  failed: {icon: CircleAlert, className: 'text-danger'},
};

/** Each try at indexing a document, newest first, as a ruled list. */
export function AttemptList({attempts}: {attempts: IngestionAttempt[]}) {
  return (
    <ol className="divide-y divide-border">
      {[...attempts].reverse().map((attempt) => {
        const {icon: Icon, className} = ICON[attempt.status];
        const {label, tone} = ATTEMPT_STATUS[attempt.status];
        const duration = formatDuration(attempt.startedAt, attempt.finishedAt);
        return (
          <li key={attempt.id} className="flex items-start gap-3 py-3">
            <RoundIcon><Icon className={className} /></RoundIcon>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium">Attempt {attempt.attemptNumber}</p>
                <Badge tone={tone} className="ml-auto">{label}</Badge>
              </div>
              <p className="text-xs tabular-nums text-muted">
                Started {formatDateTime(attempt.startedAt)}
                {duration ? ` · took ${duration}` : attempt.status === 'processing' ? ' · still running' : null}
              </p>
              {attempt.error ? <p className="mt-1.5 rounded-sm bg-danger/6 px-2 py-1 font-mono text-xs break-words text-danger">{attempt.error}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
