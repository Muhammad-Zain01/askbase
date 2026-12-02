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
  const shared = 'size-4 shrink-0';
  if (status === 'uploading') return <LoaderCircle className={cn(shared, 'animate-spin text-primary')} aria-hidden />;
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
          <li key={item.id} className="animate-rise flex items-center gap-3 px-(--pad) py-3">
            <StatusIcon status={item.status} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={item.file.name}>
                {item.file.name}
              </p>
              <p className={cn('truncate text-xs', item.error ? (item.status === 'failed' ? 'text-danger' : 'text-warning') : 'text-muted')} title={detail}>
                <span className="tabular-nums">{formatBytes(item.file.size)}</span>
                {detail ? ` · ${detail}` : null}
              </p>
            </div>
            <Badge tone={tone} dot className="hidden sm:inline-flex">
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
