import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, removeChannel, type Channel} from '@/lib/api';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {toast} from '@/ui/toast';
import {CHANNEL_TYPES} from './status';

/** Confirms removing a channel with its settings and credentials. Visitors history is kept. */
export function RemoveChannelDialog({channel, onClose, onRemoved}: {channel: Channel; onClose: () => void; onRemoved: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const {name} = channel;
  const {removal} = CHANNEL_TYPES[channel.kind];

  async function remove() {
    if (removing) return;
    setRemoving(true);
    setError('');
    try {
      await removeChannel(orgId, channel.id);
      toast(`${name} removed`);
      onRemoved(channel);
    } catch (caught) {
      setError(errorMessage(caught));
      setRemoving(false);
    }
  }

  return (
    <ConfirmSheet
      title={`Remove ${name}?`}
      description={`${removal} Visitors history is kept, and you can add the channel again later.`}
      action={removing ? 'Removing…' : 'Remove channel'}
      busy={removing}
      error={error}
      onClose={onClose}
      onConfirm={() => void remove()}
    />
  );
}
