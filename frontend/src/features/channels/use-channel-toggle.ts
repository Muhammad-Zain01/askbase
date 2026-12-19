import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, updateChannel, type Channel} from '@/lib/api';

/** Turns a channel on or off, one at a time. `pending` is the id whose switch is being saved. */
export function useChannelToggle(onChanged: (channel: Channel) => void) {
  const orgId = useOrgId();
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState('');

  async function toggle(channel: Channel) {
    if (pending) return;
    setPending(channel.id);
    setFailure('');
    try {
      onChanged(await updateChannel(orgId, channel.id, {enabled: !channel.enabled}));
    } catch (caught) {
      setFailure(errorMessage(caught));
    } finally {
      setPending(null);
    }
  }

  return {pending, failure, toggle};
}
