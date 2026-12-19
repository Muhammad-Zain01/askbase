import {useState} from 'react';
import type {Channel} from '@/lib/api';
import {dropped, EMPTY_OVERLAY, saved, withOverlay, type Overlay} from './channel-rows';
import {useChannels} from './use-channels';

/**
 * The organization's channels from one request, with what this page saved, added or removed laid over them, so a
 * change shows at once and needs no second request. The next load replaces the overlay with the server's own answer.
 */
export function useChannelRows() {
  const channels = useChannels();
  const [overlay, setOverlay] = useState<Overlay>(EMPTY_OVERLAY);
  return {
    list: withOverlay(channels.data, overlay),
    error: channels.error,
    reload: channels.reload,
    /** A channel the server returned after a save or an add. */
    apply: (channel: Channel) => setOverlay(current => saved(channels.data, current, channel)),
    /** A channel that was removed. */
    drop: (id: string) => setOverlay(current => dropped(channels.data, current, id)),
  };
}
