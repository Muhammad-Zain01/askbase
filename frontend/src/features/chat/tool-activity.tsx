import type {Activity} from '@/lib/api/agent-stream';
import {Check, LoaderCircle, X} from 'lucide-react';
import {cn} from '@/lib/cn';
import {pluralize} from '@/lib/format';
import {toolLabel} from './tool-label';

/** One tool call: what ran, through which provider, and how it ended. Shared by the live chats and saved conversations. */
export function ToolCall({item}: {item: Omit<Activity, 'toolCallId'>}) {
  const running = item.status === 'running';
  const Icon = running ? LoaderCircle : item.status === 'complete' ? Check : X;
  const label = toolLabel(item);
  const provider = item.input.provider === label ? undefined : item.input.provider;
  return (
    <span className={cn('flex items-start gap-2 py-1 text-xs', item.status === 'failed' ? 'text-danger' : 'text-muted')}>
      <Icon aria-hidden className={cn('mt-0.5 size-3.5 shrink-0', running && 'animate-spin')} />
      <span className="min-w-0 wrap-anywhere">
        <span className="font-medium">
          {label}{provider && ` · ${provider}`} · {item.status}
        </span>
        {item.count !== undefined ? <span> · {pluralize(item.count, 'result')}</span> : null}
        {item.elapsed !== undefined ? <span className="tabular-nums"> · {item.elapsed} ms</span> : null}
      </span>
    </span>
  );
}

export function ToolActivity({items = []}: {items?: Activity[]}) {
  if (!items.length) return null;
  return <div className="my-2" role="status">{items.map((item) => <ToolCall key={item.toolCallId} item={item} />)}</div>;
}
