import type {ChannelKind} from '@/lib/api';
import {cn} from '@/lib/cn';
import {CHANNEL_TYPES} from './status';

const SIZES = {sm: 'size-7 rounded-md [&_svg]:size-4', md: 'size-9 rounded-md [&_svg]:size-[18px]', lg: 'size-10 rounded-lg [&_svg]:size-5'};
/** Channels that are another company's app. Their marks keep their own colours, on white like the app logos. */
const BRANDS: ReadonlySet<ChannelKind> = new Set(['slack', 'gmail', 'telegram', 'vapi']);

/** A channel's icon in its tile. The name is always written beside it, so it is decorative. */
export function ChannelIcon({kind, size}: {kind: ChannelKind; size: keyof typeof SIZES}) {
  const {icon: Icon} = CHANNEL_TYPES[kind];
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center', SIZES[size],
      BRANDS.has(kind) ? 'border border-border bg-surface' : 'bg-primary/8 text-primary')}>
      <Icon />
    </span>
  );
}
