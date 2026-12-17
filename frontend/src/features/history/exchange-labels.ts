import type {Exchange, VisitorChannel} from '@/lib/api';
import type {BadgeTone} from '@/ui/badge';

export const ANSWER_STATUS: Record<Exchange['status'], {label: string; tone: BadgeTone}> = {
  pending: {label: 'Responding', tone: 'primary'},
  answered: {label: 'Answered', tone: 'success'},
  conversation: {label: 'Chat', tone: 'neutral'},
  no_answer: {label: 'Unanswered', tone: 'warning'},
};

export const FEEDBACK_LABEL: Record<NonNullable<Exchange['feedback']>, string> = {up: 'Helpful', down: 'Not helpful'};

/** What the Visitors lists call each channel. */
export const CHANNEL_LABEL: Record<VisitorChannel, string> = {web: 'Web chat', api: 'API', slack: 'Slack'};
