import type {VisitorConversationStatus} from '@/lib/api';
import {Badge} from '@/ui/badge';

export function ConversationStatus({status}: {status: VisitorConversationStatus}) {
  return status === 'live' ? <Badge tone="success" dot>Live</Badge> : <Badge dot>Ended</Badge>;
}
