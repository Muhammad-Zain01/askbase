import {Copy, Sparkles} from 'lucide-react';
import type {Citation} from '@/lib/api';
import {passageLocation} from '@/lib/format';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {Tooltip} from '@/ui/tooltip';
import {splitCitationMarkers, type ChatMessage} from './conversation';
import {RetrievalInspector} from './retrieval-inspector';

function AssistantAvatar() {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary" aria-hidden>
      <Sparkles className="size-3.5" />
    </span>
  );
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Answer copied');
  } catch {
    toast.error('Could not copy. Select the text and copy it instead.');
  }
}

/** The answer, with each [n] marker that matches a cited passage turned into a button that opens it. */
function AnswerText({content, citations, onOpen}: {content: string; citations: Citation[]; onOpen: (citation: Citation) => void}) {
  return splitCitationMarkers(content, citations).map((part, index) =>
    typeof part === 'string' ? (
      part
    ) : (
      <button
        key={index}
        type="button"
        onClick={() => onOpen(part)}
        aria-label={`Open source ${part.id}: ${part.filename}`}
        className="focus-ring mx-0.5 inline-flex h-4.5 min-w-4.5 -translate-y-px items-center justify-center rounded-sm bg-primary/10 px-1 align-middle font-mono text-2xs font-medium text-primary transition-colors hover:bg-primary/20"
      >
        {part.id}
      </button>
    ),
  );
}

/** The passages an answer used, as buttons that open the passage. */
function Sources({citations, onOpen}: {citations: Citation[]; onOpen: (citation: Citation) => void}) {
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted">Sources</p>
      <ul className="flex flex-wrap gap-1.5">
        {citations.map((citation) => (
          <li key={citation.id}>
            <button
              type="button"
              onClick={() => onOpen(citation)}
              className="focus-ring inline-flex h-7 max-w-72 items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-xs shadow-xs transition-colors hover:border-primary/40 hover:bg-primary/5"
            >
              <span className="font-mono text-2xs font-medium text-primary">{citation.id}</span>
              <span className="truncate font-medium">{citation.source_title || citation.filename}</span>
              <span className="shrink-0 text-muted">{passageLocation(citation)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function MessageView({message, onOpenCitation}: {message: ChatMessage; onOpenCitation: (citation: Citation) => void}) {
  if (message.role === 'user') {
    return (
      <article className="animate-rise flex justify-end" aria-label="Your question">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-lg rounded-br-sm bg-primary px-3.5 py-2.5 text-sm text-primary-text">{message.content}</p>
      </article>
    );
  }

  return (
    <article className="animate-rise group flex gap-3" aria-label="Answer">
      <AssistantAvatar />
      <div className="min-w-0 flex-1 pt-1">
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">
          <AnswerText content={message.content} citations={message.citations} onOpen={onOpenCitation} />
        </p>
        {message.citations.length ? <Sources citations={message.citations} onOpen={onOpenCitation} /> : null}
        <div className="mt-2 flex items-center gap-1">
          {message.retrieval ? <RetrievalInspector retrieval={message.retrieval} citations={message.citations} /> : null}
          <div className="opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <Tooltip label="Copy answer">
              <Button variant="ghost" size="icon-sm" aria-label="Copy answer" onClick={() => void copy(message.content)}>
                <Copy aria-hidden />
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>
    </article>
  );
}

/** Shown while a saved conversation's messages load. */
export function MessagesSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading messages">
      <div className="flex justify-end">
        <Skeleton className="h-9 w-2/5 rounded-lg" />
      </div>
      <div className="flex gap-3">
        <Skeleton className="size-7 shrink-0" />
        <div className="flex-1 space-y-2 pt-1">
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-4/5" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </div>
      <div className="flex justify-end">
        <Skeleton className="h-9 w-1/3 rounded-lg" />
      </div>
    </div>
  );
}

/** Shown while an answer is on its way. */
export function PendingAnswer() {
  return (
    <div className="flex gap-3" role="status" aria-label="Generating answer">
      <AssistantAvatar />
      <div className="min-w-0 flex-1 space-y-2 pt-1">
        <p className="text-xs text-muted">Generating answer from your documents…</p>
        <Skeleton className="h-3 w-11/12" />
        <Skeleton className="h-3 w-3/4" />
      </div>
    </div>
  );
}
