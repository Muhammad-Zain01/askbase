import {ExternalLink} from 'lucide-react';
import type {WebChannel} from '@/lib/api';
import {ChannelPanel} from '../channel-section';
import {CopyField} from '../copy-field';
import {hostedUrl} from '../embed';

export function WebSections({channel}: {channel: WebChannel}) {
  return (
    <ChannelPanel title="Hosted page">
      {channel.enabled && channel.version !== null ? (
        <>
          <CopyField label="Hosted link" value={hostedUrl(channel.id)} hint="Anyone with this link can chat with your assistant." />
          <a href={hostedUrl(channel.id)} target="_blank" rel="noopener" className="text-link inline-flex items-center gap-1 text-sm">
            Open chat <ExternalLink aria-hidden className="size-3.5" />
          </a>
        </>
      ) : <p className="text-sm text-muted">The hosted link appears once this channel is on.</p>}
    </ChannelPanel>
  );
}
