import type {Channel} from '@/lib/api';

/** A channel as the list returns it, for tests. */
export function channel(overrides: Record<string, unknown> = {}): Channel {
  const kind = (overrides.kind as string | undefined) ?? 'web';
  const extra = kind === 'api' ? {keys: []} : kind === 'vapi' ? {keys: [], endpointUrl: 'https://ask.example.com/api/v1/vapi', greeting: '', pausedMessage: 'Closed.', waitingMessage: 'One moment.', troubleMessage: 'Sorry.', dailyLimit: 1000} : kind === 'slack' ? {allowedUsers: [], webhookUrl: null} : kind === 'gmail' ? {address: 'bot@gmail.com', allowedUsers: [], answerAddresses: [], senderName: ''} : kind === 'telegram' ? {username: 'askbase_bot', allowedUsers: []} : kind === 'whatsapp' ? {provider: 'meta', number: '+15550783881', accountName: 'Acme', verifyToken: 'verify-me', contact: 'help@example.com', dailyLimit: 1000, allowedUsers: [], webhookUrl: 'https://ask.example.com/api/v1/channels/c1/webhook', webhookState: 'receiving', registered: true} : kind === 'widget' ? {acceptsLegacyEmbed: false, allowedOrigins: [], welcome: '', autofocus: true} : {title: ''};
  return {
    id: 'c1', name: 'Web chat', instructions: '', kind, enabled: true, status: 'connected', updatedAt: '2026-12-12T10:00:00Z', lastActivityAt: null,
    versionPin: null, version: 8, error: null, ...extra, ...overrides,
  } as Channel;
}
