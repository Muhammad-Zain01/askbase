import type {Exchange, VisitorChannel} from '@/lib/api';
import type {BadgeTone} from '@/ui/badge';

export const ANSWER_STATUS: Record<Exchange['status'], {label: string; tone: BadgeTone}> = {
  pending: {label: 'Responding', tone: 'primary'},
  answered: {label: 'Answered', tone: 'neutral'},
  conversation: {label: 'Chat', tone: 'neutral'},
  no_answer: {label: 'Unanswered', tone: 'warning'},
};

export const FEEDBACK_LABEL: Record<NonNullable<Exchange['feedback']>, string> = {up: 'Helpful', down: 'Not helpful'};

/** What the Conversations lists call each kind of channel. */
export const CHANNEL_LABEL: Record<VisitorChannel, string> = {web: 'Web chat', widget: 'Widget', api: 'API', vapi: 'Vapi', slack: 'Slack', gmail: 'Gmail', telegram: 'Telegram', whatsapp: 'WhatsApp'};

/** The channel's own name, or its kind once it has been removed: its conversations stay. */
export function channelLabel(item: {channelKind: VisitorChannel; channelName: string | null}): string {
  return item.channelName ?? `${CHANNEL_LABEL[item.channelKind]} (removed)`;
}

/** Sources with no recorded call: saved before calls were kept, or shown while workspace activity is hidden. */
export function unplacedSources(exchange: Exchange) {
  return exchange.sources.flatMap((source, index) => (exchange.steps[source.step ?? -1] ? [] : [index]));
}
