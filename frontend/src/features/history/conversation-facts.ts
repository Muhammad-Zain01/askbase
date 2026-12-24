import type {Exchange} from '@/lib/api';

const distinct = <T,>(values: T[]) => [...new Set(values)];

/** What a conversation's page says about it as a whole, read from its saved messages, oldest first. */
export function conversationFacts(exchanges: Exchange[]) {
  const versions = distinct(exchanges.map((turn) => turn.version));
  const keys = distinct(exchanges.map((turn) => turn.keyName));
  return {
    versions,
    keys: keys.filter((name) => name !== null),
    /** One version and one key answered everything, so the messages need not repeat them. */
    sameOrigin: versions.length === 1 && keys.length === 1,
    unanswered: exchanges.filter((turn) => turn.unanswered).length,
    helpful: exchanges.filter((turn) => turn.feedback === 'up').length,
    unhelpful: exchanges.filter((turn) => turn.feedback === 'down').length,
  };
}
