import type {ChannelKind} from '@/lib/api';
import {cn} from '@/lib/cn';
import {CHANNEL_TYPES} from './status';

const SIZES = {sm: 'size-7 [&_svg]:size-4', md: 'size-9 [&_svg]:size-[18px]', lg: 'size-12 [&_svg]:size-6'};
/** Channels that are another company's app. Their marks keep their own colours. */
const BRANDS: ReadonlySet<ChannelKind> = new Set(['slack', 'gmail', 'telegram', 'vapi', 'whatsapp']);

/** A channel's icon in a round tile. The name is always written beside it, so it is decorative. */
export function ChannelIcon({kind, size = 'md', className}: {kind: ChannelKind; size?: keyof typeof SIZES; className?: string}) {
  const {icon: Icon} = CHANNEL_TYPES[kind];
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-full', SIZES[size], BRANDS.has(kind) ? 'bg-background' : 'bg-primary/8 text-primary', className)}>
      <Icon />
    </span>
  );
}
