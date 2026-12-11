import {ThumbsDown, ThumbsUp} from 'lucide-react';
import {AnswerText} from '@/features/chat/answer-text';
import {AssistantAvatar, UserMessageBubble} from '@/features/chat/message-parts';
import type {Exchange} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {ExchangeActions} from './exchange-actions';
import {ANSWER_STATUS, FEEDBACK_LABEL} from './exchange-labels';
import {ExchangeSources} from './exchange-sources';

export function ExchangeDetails({exchange, onPromoted}: {exchange: Exchange; onPromoted: () => void}) {
  const status = ANSWER_STATUS[exchange.status];
  const hasSources = exchange.sources.length > 0;
  const answer = hasSources ? exchange.answer.replace(/(?:\s*\[\d+\])+\s*$/, '') : exchange.answer;
  return (
    <>
      <article aria-label="Visitor message" className="flex flex-col items-end gap-1">
        <p className="text-2xs font-medium text-muted">Visitor</p>
        <UserMessageBubble content={exchange.question} />
      </article>
      <article aria-label="Assistant message" className="flex items-start gap-2 sm:max-w-[88%] sm:gap-3">
        <div className="mt-5"><AssistantAvatar /></div>
        <div className="min-w-0">
          <p className="mb-1 text-2xs font-medium text-muted">Assistant</p>
          <div className="w-fit max-w-full rounded-lg rounded-bl-sm border border-border bg-surface-alt px-4 py-2.5 text-sm">
            {exchange.status === 'pending' ? (
              <p className="text-muted" role="status">Waiting for the assistant’s answer…</p>
            ) : <AnswerText content={answer} />}
            {hasSources ? <ExchangeSources exchange={exchange} /> : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-muted">
            <span><time dateTime={exchange.createdAt}>{formatDateTime(exchange.createdAt)}</time> · Release {exchange.release}</span>
            <Badge tone={status.tone}>{status.label}</Badge>
            {exchange.feedback ? (
              <Badge tone={exchange.feedback === 'up' ? 'primary' : 'danger'}>
                {exchange.feedback === 'up' ? <ThumbsUp className="size-3" aria-hidden /> : <ThumbsDown className="size-3" aria-hidden />}
                {FEEDBACK_LABEL[exchange.feedback]}
              </Badge>
            ) : null}
            {exchange.status !== 'pending' ? <ExchangeActions exchange={exchange} onPromoted={onPromoted} /> : null}
          </div>
        </div>
      </article>
    </>
  );
}
