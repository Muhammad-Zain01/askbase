import {useDocuments} from '@/features/documents/documents-context';
import type {Assistant, Channel, Version} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {versionLabel} from './target';
import type {VersionFormValues} from './version-form';
import type {ToolOptions} from './version-tools';

export function ChannelImpact({channels}: {channels: Channel[]}) {
  const following = channels.filter(channel => channel.versionPin === null);
  const live = following.filter(channel => channel.enabled);
  const off = following.filter(channel => !channel.enabled);
  const pinned = channels.filter(channel => channel.versionPin !== null);
  return (
    <div className="space-y-1 border-t border-border pt-2">
      <p className="font-medium text-fg">{live.length ? 'Move immediately' : 'No enabled channels will change'}</p>
      {live.length > 0 && <p>{live.map(channel => channel.name).join(', ')}</p>}
      {off.length > 0 && <p>Follow latest when switched on · {off.map(channel => channel.name).join(', ')}</p>}
      {pinned.length > 0 && <p>Stay pinned · {pinned.map(channel => `${channel.name} (#${channel.versionPin})`).join(', ')}</p>}
    </div>
  );
}

export function PublishSummary({assistant, channels, source, values, options}: {
  assistant?: Assistant;
  channels: Channel[];
  source?: Version;
  values: VersionFormValues;
  options: ToolOptions;
}) {
  const {summary, loading, error} = useDocuments();
  const model = source ? values.chatModel : assistant?.effectiveChatModel;
  const passages = source ? values.topK : assistant?.topK;
  const instructions = source ? values.instructions : assistant?.instructions;
  const tools = [
    ...(values.tools.knowledge ? ['Knowledge'] : []),
    ...options.web.filter(item => values.tools.web.includes(item.id)).map(item => item.name),
    ...options.operations.filter(item => values.tools.operations.includes(item.key)).map(item => `${item.connectorName} · ${item.method} ${item.label ?? item.name}`),
  ];
  return (
    <section aria-label="Publication summary" className="space-y-2 rounded-lg border border-border bg-surface-alt p-4 text-xs text-muted wrap-anywhere">
      <h3 className="text-sm font-semibold text-fg">What will change</h3>
      <p>{source ? `Knowledge from ${versionLabel(source)} · ${pluralize(source.passageCount, 'passage')}`
        : loading || error ? 'Saved draft · Source counts unavailable'
        : `Saved draft · ${pluralize(summary.ready, 'ready source')} · ${pluralize(summary.passages, 'passage')}`}</p>
      <p>{model} · {passages ? pluralize(Number(passages), 'passage') : '—'} per search</p>
      {instructions ? <details><summary className="cursor-pointer font-medium text-fg">Review instructions</summary>
        <p className="mt-1 whitespace-pre-wrap">{instructions}</p></details> : <p>No additional instructions</p>}
      <p>Selected tools · {tools.join(', ') || 'None'}</p>
      {options.operations.filter(o => o.audience && values.tools.operations.includes(o.key)).map(o => {
        const web = channels.filter(c => o.audience?.channels.includes(c.id)).map(c => c.name);
        return <p key={o.key}>{o.label} · {o.audience?.members ? 'Workspace members' : 'Administrators'}
          {web.length > 0 && ' · Eligible Web chats and widgets when serving this version: ' + web.join(', ')}</p>;
      })}
      <ChannelImpact channels={channels} />
    </section>
  );
}
