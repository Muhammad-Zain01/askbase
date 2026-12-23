import {KeysCard} from '@/features/keys/keys-card';
import type {ApiChannel} from '@/lib/api';
import {ChannelPanel} from '../channel-section';
import {CopyField} from '../copy-field';
import {responsesUrl} from '../embed';

/** The response API. Keys arrive with the channel list. `onKeysChanged` asks the page to reload it. */
export function ApiSections({channel, onKeysChanged}: {channel: ApiChannel; onKeysChanged: () => void}) {
  return (
    <>
      <ChannelPanel title="Endpoint" description="Ask the assistant questions from your server with the response API or an OpenAI-compatible client.">
        <CopyField label="Endpoint" value={responsesUrl()} hint="Send this channel's key as Authorization: Bearer <key>. A key answers only through its own channel." />
      </ChannelPanel>
      <KeysCard channelId={channel.id} keys={channel.keys} onChanged={onKeysChanged} />
    </>
  );
}
