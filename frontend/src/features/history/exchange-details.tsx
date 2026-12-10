import {ThumbsDown, ThumbsUp} from 'lucide-react';
import type {Exchange} from '@/lib/api';
import {formatDateTime, passageLocation} from '@/lib/format';
import {AnswerText} from '@/features/chat/answer-text';
import {Badge} from '@/ui/badge';
import {ANSWER_STATUS, FEEDBACK_LABEL} from './exchange-labels';

export function ExchangeDetails({exchange}: {exchange: Exchange}) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-auto text-xs text-muted">{formatDateTime(exchange.createdAt)} · Release {exchange.release}</span>
        <Badge tone={ANSWER_STATUS[exchange.status].tone}>{ANSWER_STATUS[exchange.status].label}</Badge>
        {exchange.feedback ? (
          <Badge tone={exchange.feedback === 'up' ? 'primary' : 'danger'}>
            {exchange.feedback === 'up' ? <ThumbsUp className="size-3" aria-hidden /> : <ThumbsDown className="size-3" aria-hidden />}
            {FEEDBACK_LABEL[exchange.feedback]}
          </Badge>
        ) : null}
      </div>
      <div>
        <p className="text-2xs font-medium text-muted">Visitor</p>
        <p className="whitespace-pre-wrap break-words text-sm font-medium">{exchange.question}</p>
      </div>
      <div>
        <p className="text-2xs font-medium text-muted">Assistant</p>
        {exchange.status === 'pending' ? <p className="text-sm text-muted" role="status">Waiting for the assistant’s answer…</p> : <AnswerText content={exchange.answer} />}
        {exchange.sources.length ? (
          <ul aria-label="Sources" className="mt-2 space-y-0.5 break-words text-xs text-muted">
            {exchange.sources.map((source, index) => (
              <li key={index}>{source.source_title || source.filename} · {passageLocation(source)}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </>
  );
}
