import {CircleAlert, CircleCheck, FileText, LoaderCircle, RotateCw, X} from 'lucide-react';
import {formatBytes} from '@/lib/format';
import {cn} from '@/lib/cn';
import {Badge, type BadgeTone} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Tooltip} from '@/ui/tooltip';
import type {UploadItem, UploadStatus} from './upload-queue';

const STATUS: Record<UploadStatus, {label: string; tone: BadgeTone}> = {
  queued: {label: 'Queued', tone: 'neutral'},
  uploading: {label: 'Uploading', tone: 'primary'},
  submitted: {label: 'Submitted', tone: 'success'},
  failed: {label: 'Failed', tone: 'danger'},
  rejected: {label: 'Not uploaded', tone: 'warning'},
};

function StatusIcon({status}: {status: UploadStatus}) {
  const shared = 'size-3.5 shrink-0';
  if (status === 'uploading') return <LoaderCircle className={cn(shared, 'animate-spin text-fg')} aria-hidden />;
  if (status === 'submitted') return <CircleCheck className={cn(shared, 'text-success')} aria-hidden />;
  if (status === 'failed' || status === 'rejected') return <CircleAlert className={cn(shared, status === 'failed' ? 'text-danger' : 'text-warning')} aria-hidden />;
  return <FileText className={cn(shared, 'text-muted')} aria-hidden />;
}

/** One row per file added this visit, newest first, with its status and what can be done with it. */
export function UploadList({items, onRetry, onRemove}: {items: UploadItem[]; onRetry: (id: string) => void; onRemove: (id: string) => void}) {
  return (
    <ul className="divide-y divide-border" aria-label="Files added this session">
      {[...items].reverse().map((item) => {
        const {label, tone} = STATUS[item.status];
        const detail = item.status === 'submitted' ? 'Track progress in Jobs' : item.error;
        return (
          <li key={item.id} className="animate-rise flex h-10 items-center gap-2.5 px-(--pad)">
            <StatusIcon status={item.status} />
            <p className="min-w-0 truncate text-sm font-medium" title={item.file.name}>
              {item.file.name}
            </p>
            <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{formatBytes(item.file.size)}</span>
            {detail ? (
              <p className={cn('hidden min-w-0 flex-1 truncate text-xs @xl:block', item.status === 'failed' ? 'text-danger' : item.status === 'rejected' ? 'text-warning' : 'text-muted')} title={detail}>
                {detail}
              </p>
            ) : <span className="flex-1" />}
            <Badge tone={tone} dot className="hidden shrink-0 sm:inline-flex">
              {label}
            </Badge>
            <div className="flex w-14 shrink-0 justify-end gap-0.5">
              {item.status === 'failed' ? (
                <Tooltip label="Try again">
                  <Button variant="ghost" size="icon-sm" aria-label={`Try ${item.file.name} again`} onClick={() => onRetry(item.id)}>
                    <RotateCw aria-hidden />
                  </Button>
                </Tooltip>
              ) : null}
              {item.status !== 'uploading' ? (
                <Tooltip label="Remove from list">
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${item.file.name} from the list`} onClick={() => onRemove(item.id)}>
                    <X aria-hidden />
                  </Button>
                </Tooltip>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
