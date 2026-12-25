import type {ReactNode} from 'react';
import {Copy, Search} from 'lucide-react';
import type {Citation, ConfirmationAnswer} from '@/lib/api';
import {targetLabel} from '@/features/versions/target';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {Tooltip} from '@/ui/tooltip';
import {ToolActivity} from './tool-activity';
import {AnswerText} from './answer-text';
import {DeleteCard} from './delete-card';
import {hasIndexedPassages, withoutMarkers, type ChatMessage} from './conversation';
import {AssistantHeader, AssistantMessage, PendingStatus, SourceChip, UserMessage} from './message-parts';
import {sourceDetail} from './source-detail';

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Answer copied');
  } catch {
    toast.error('Could not copy. Select the text and copy it instead.');
  }
}

/** The passages an answer used, as chips that open the passage. */
function Sources({citations, onOpen}: {citations: Citation[]; onOpen: (citation: Citation) => void}) {
  return (
    <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Sources">
      {citations.map((citation) => (
        <li key={citation.id} className="max-w-full">
          <SourceChip title={citation.source_title || citation.filename} detail={sourceDetail(citation)} onClick={() => onOpen(citation)} />
        </li>
      ))}
    </ul>
  );
}

/**
 * One message. `actions` are extra buttons next to an answer's own (the visitor chat puts its rating there).
 * `onConfirm` shows the delete card of an answer that asks for one.
 * `onInspect` adds the retrieval button; `inspected` marks the answer the inspector is showing.
 */
export function MessageView({message, onOpenCitation, actions, name, onInspect, onConfirm, inspected = false}: {
  message: ChatMessage;
  onOpenCitation: (citation: Citation) => void;
  actions?: ReactNode;
  name?: string;
  onInspect?: (message: ChatMessage) => void;
  onConfirm?: (message: ChatMessage, answer: ConfirmationAnswer) => Promise<void>;
  inspected?: boolean;
}) {
  if (message.role === 'user') return <UserMessage content={message.content} />;
  const answer = withoutMarkers(message.content);
  return (
    <AssistantMessage
      name={name}
      meta={message.retrieval?.target && (
        <span className="text-xs text-muted">
          {message.retrieval.requested_target === 'latest' && 'Latest · '}{targetLabel(message.retrieval.target)}
          {message.retrieval.status === 'no_answer' && ' · Insufficient evidence'}
        </span>
      )}
      actions={
        <>
          <Tooltip label="Copy answer">
            <Button variant="ghost" size="icon-sm" aria-label="Copy answer" onClick={() => void copy(answer)}>
              <Copy aria-hidden />
            </Button>
          </Tooltip>
          {hasIndexedPassages(message) && onInspect ? (
            <Tooltip label="Inspect retrieval">
              <Button variant="ghost" size="icon-sm" aria-label="Inspect retrieval" aria-pressed={inspected} className={inspected ? 'text-fg' : undefined} onClick={() => onInspect(message)}>
                <Search aria-hidden />
              </Button>
            </Tooltip>
          ) : null}
          {actions}
        </>
      }
    >
      <ToolActivity items={message.retrieval?.activity ?? message.activity} />
      <AnswerText content={answer} />
      {message.retrieval?.confirmation && onConfirm && <DeleteCard confirmation={message.retrieval.confirmation} onAnswer={(next) => onConfirm(message, next)} />}
      {message.citations.length ? <Sources citations={message.citations} onOpen={onOpenCitation} /> : null}
    </AssistantMessage>
  );
}

/** Shown while a saved conversation's messages load. */
export function MessagesSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading messages">
      <div className="flex justify-end">
        <Skeleton className="h-9 w-2/5 rounded-xl" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-3 w-11/12" />
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-1/2" />
      </div>
      <div className="flex justify-end">
        <Skeleton className="h-9 w-1/3 rounded-xl" />
      </div>
    </div>
  );
}

/** Shown while an answer is on its way. */
export function PendingAnswer({name, activity}: {name?: string; activity?: ChatMessage['activity']}) {
  return (
    <div aria-label="Generating answer" role="group">
      <AssistantHeader name={name} />
      {activity?.length ? <ToolActivity items={activity} /> : <PendingStatus>Working…</PendingStatus>}
    </div>
  );
}
