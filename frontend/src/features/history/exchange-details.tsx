import {ThumbsDown, ThumbsUp} from 'lucide-react';
import {AnswerText} from '@/features/chat/answer-text';
import {withoutMarkers} from '@/features/chat/conversation';
import {AssistantMessage, PendingStatus, UserMessage} from '@/features/chat/message-parts';
import type {Exchange} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {ExchangeActions} from './exchange-actions';
import {ANSWER_STATUS, FEEDBACK_LABEL, unplacedSources} from './exchange-labels';
import {ExchangeSources} from './exchange-sources';
import {ExchangeSteps} from './exchange-steps';

/** One saved exchange in the same message language as the live chats: the visitor's question, then the tool calls behind the answer, the answer and its review details.
 * `showOrigin` adds the version and key, for a conversation where they differ between messages. */
export function ExchangeDetails({exchange, showOrigin = true, onPromoted}: {exchange: Exchange; showOrigin?: boolean; onPromoted: () => void}) {
  const status = ANSWER_STATUS[exchange.status];
  return (
    <>
      <UserMessage content={exchange.question} label="Visitor message" meta={<p className="text-2xs text-muted">Visitor</p>} />
      <AssistantMessage
        label="Assistant message"
        meta={
          <>
            <span><time dateTime={exchange.createdAt}>{formatDateTime(exchange.createdAt)}</time>{showOrigin ? ` · Version ${exchange.version}${exchange.keyName ? ` · Key “${exchange.keyName}”` : ''}` : null}</span>
            <Badge tone={status.tone}>{status.label}</Badge>
            {exchange.deliveryFailed && <Badge dot tone="warning">Delivery problem</Badge>}
            {exchange.feedback ? (
              <Badge tone={exchange.feedback === 'up' ? 'neutral' : 'danger'}>
                {exchange.feedback === 'up' ? <ThumbsUp className="size-3" aria-hidden /> : <ThumbsDown className="size-3" aria-hidden />}
                {FEEDBACK_LABEL[exchange.feedback]}
              </Badge>
            ) : null}
          </>
        }
        actions={exchange.status !== 'pending' ? <ExchangeActions exchange={exchange} onPromoted={onPromoted} /> : undefined}
      >
        <ExchangeSteps exchange={exchange} />
        {exchange.status === 'pending' ? <PendingStatus>Waiting for the assistant’s answer…</PendingStatus> : <AnswerText content={withoutMarkers(exchange.answer)} />}
        <ExchangeSources exchange={exchange} indexes={unplacedSources(exchange)} />
        {exchange.deliveryFailed && <p className="text-xs text-muted">{exchange.deliveryReason ?? 'This reply may not have reached the person. An owner or admin can see why.'}</p>}
      </AssistantMessage>
    </>
  );
}
