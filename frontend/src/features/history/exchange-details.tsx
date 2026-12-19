import {ThumbsDown, ThumbsUp} from 'lucide-react';
import {AnswerText} from '@/features/chat/answer-text';
import {AssistantMessage, PendingStatus, UserMessage} from '@/features/chat/message-parts';
import type {Exchange} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {ExchangeActions} from './exchange-actions';
import {ANSWER_STATUS, FEEDBACK_LABEL} from './exchange-labels';
import {ExchangeSources} from './exchange-sources';

/** One saved exchange in the same message language as the live chats: the visitor's question, then the answer with its review details. */
export function ExchangeDetails({exchange, onPromoted}: {exchange: Exchange; onPromoted: () => void}) {
  const status = ANSWER_STATUS[exchange.status];
  const hasSources = exchange.sources.length > 0;
  const answer = hasSources ? exchange.answer.replace(/(?:\s*\[\d+\])+\s*$/, '') : exchange.answer;
  return (
    <>
      <UserMessage content={exchange.question} label="Visitor message" meta={<p className="text-2xs text-muted">Visitor</p>} />
      <AssistantMessage
        label="Assistant message"
        meta={
          <>
            <span><time dateTime={exchange.createdAt}>{formatDateTime(exchange.createdAt)}</time> · Version {exchange.version}</span>
            <Badge tone={status.tone}>{status.label}</Badge>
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
        {exchange.status === 'pending' ? <PendingStatus>Waiting for the assistant’s answer…</PendingStatus> : <AnswerText content={answer} />}
        {hasSources ? <ExchangeSources exchange={exchange} /> : null}
      </AssistantMessage>
    </>
  );
}
