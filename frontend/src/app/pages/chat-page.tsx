import {useEffect, useRef, useState} from 'react';
import {Link, useNavigate, useParams} from 'react-router';
import {History, PanelRight, Upload} from 'lucide-react';
import {useChat, useConversation} from '@/features/chat/chat-context';
import {chatPath} from '@/features/chat/chat-path';
import {CitationSheet} from '@/features/chat/citation-sheet';
import {Composer} from '@/features/chat/composer';
import type {ChatMessage} from '@/features/chat/conversation';
import {NEW_CONVERSATION, type Conversation} from '@/features/chat/conversation-store';
import {MessagesSkeleton, MessageView, PendingAnswer} from '@/features/chat/message-view';
import {RetrievalInspector, RetrievalPassages} from '@/features/chat/retrieval-inspector';
import {useMediaQuery} from '@/features/chat/use-media-query';
import {useDocuments} from '@/features/documents/documents-context';
import {TargetSelect} from '@/features/releases/target-select';
import {SessionList} from '@/features/sessions/session-list';
import {useSessions} from '@/features/sessions/sessions-context';
import type {Citation} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {InfoTip} from '@/ui/info-tip';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Tooltip} from '@/ui/tooltip';

/** Shown in a new conversation before its first question. */
function StartHere() {
  const {summary: library, documents} = useDocuments();
  const hasDocuments = documents === null || library.ready > 0;
  return (
    <div className="mx-auto my-auto w-full max-w-sm pb-[15vh] text-center">
      <h2 className="text-base font-medium">Ask about your documents</h2>
      <p className="mt-1 text-sm text-muted">
        {hasDocuments
          ? 'Answers include links to the passages they use. You can return to this conversation later.'
          : 'There are no documents to search yet. Add some on the Knowledge page first.'}
      </p>
      {hasDocuments ? null : (
        <Link to="/knowledge" className={buttonVariants({variant: 'outline', size: 'sm', className: 'mt-3'})}>
          <Upload aria-hidden />
          Add documents
        </Link>
      )}
    </div>
  );
}

function ConversationBody({conversation, onRetry, onOpenCitation, onInspect, inspectedId}: {conversation: Conversation; onRetry: () => void; onOpenCitation: (citation: Citation) => void; onInspect: (message: ChatMessage) => void; inspectedId: string | undefined}) {
  if (conversation.status === 'loading') return <MessagesSkeleton />;
  if (conversation.status === 'error') {
    return (
      <Alert
        tone="danger"
        title="Could not load this conversation"
        action={
          <div className="flex gap-1.5">
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
            <Link to={chatPath(null)} className={buttonVariants({variant: 'ghost', size: 'sm'})}>
              New chat
            </Link>
          </div>
        }
      >
        {conversation.loadError}
      </Alert>
    );
  }
  if (!conversation.messages.length && !conversation.pending) return <StartHere />;
  return (
    <div className="space-y-5" role="log" aria-label="Conversation" aria-live="polite">
      {conversation.messages.map((message) => (
        <MessageView key={message.id} message={message} onOpenCitation={onOpenCitation} onInspect={onInspect} inspected={message.id === inspectedId} />
      ))}
      {conversation.pending ? <PendingAnswer activity={conversation.activity} /> : null}
    </div>
  );
}

export function ChatPage() {
  const {sessionId = null} = useParams();
  const key = sessionId ?? NEW_CONVERSATION;
  const conversation = useConversation(key);
  const {target, setTarget, setDraft, send, stop, dismissError, forget} = useChat();
  const {sessions} = useSessions();
  const navigate = useNavigate();
  const [openCitation, setOpenCitation] = useState<Citation | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const docked = useMediaQuery('(min-width: 1024px)');
  const scroller = useRef<HTMLDivElement>(null);

  // Which conversation is on screen now, read after an answer arrives (by then the person may have moved on).
  const shown = useRef(key);
  useEffect(() => {
    shown.current = key;
  }, [key]);

  // Keep the newest message in view.
  useEffect(() => {
    scroller.current?.scrollTo({top: scroller.current.scrollHeight, behavior: 'smooth'});
  }, [key, conversation.messages.length, conversation.pending]);

  const submit = async () => {
    const savedAs = await send(key, conversation.draft);
    // A new conversation is saved now: give it its own address, unless the person has gone to another one.
    if (savedAs && key === NEW_CONVERSATION && shown.current === NEW_CONVERSATION) void navigate(chatPath(savedAs), {replace: true});
  };

  const title = sessionId ? (sessions?.find((session) => session.id === sessionId)?.title ?? 'Conversation') : 'New chat';

  // The answer the inspector shows: the one chosen, else the newest that has a retrieval trace.
  const inspected =
    conversation.messages.find((message) => message.id === inspectedId && message.retrieval) ?? conversation.messages.findLast((message) => message.role === 'assistant' && message.retrieval);
  const inspect = (message: ChatMessage) => {
    setInspectedId(message.id);
    setInspectorOpen(true);
  };

  return (
    <div className="flex h-full min-h-0">
      <SessionList activeId={sessionId} newChatActive={sessionId === null} className="hidden w-60 shrink-0 border-r border-border bg-surface lg:flex" />

      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
          <Button variant="ghost" size="icon-sm" aria-label="Conversations" className="lg:hidden" onClick={() => setListOpen(true)}>
            <History aria-hidden />
          </Button>
          <h1 className="truncate text-sm font-medium">{title}</h1>
          <InfoTip label="chat answers" side="bottom">
            <p>Answers come only from your indexed documents, with the passages they are based on. Choose the draft to ask the working copy, or a release to ask exactly what was published.</p>
          </InfoTip>
          <div className="ml-auto shrink-0">
            <TargetSelect aria-label="Answer from" value={target} onValueChange={setTarget} className="h-7 w-auto min-w-36 text-xs" />
          </div>
          <Tooltip label="Retrieval inspector">
            <Button variant="ghost" size="icon-sm" aria-label="Retrieval inspector" aria-pressed={inspectorOpen} className={inspectorOpen ? 'bg-fg/6 text-fg' : undefined} onClick={() => setInspectorOpen(!inspectorOpen)}>
              <PanelRight aria-hidden />
            </Button>
          </Tooltip>
        </header>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col gap-5 px-4 py-5">
            <ConversationBody conversation={conversation} onRetry={() => forget(key)} onOpenCitation={setOpenCitation} onInspect={inspect} inspectedId={inspected?.id} />
          </div>
        </div>

        <div className="shrink-0 px-4 pb-3 pt-2">
          <div className="mx-auto max-w-[720px] space-y-2">
            {conversation.sendError ? (
              <Alert
                tone="danger"
                action={
                  <Button variant="ghost" size="xs" onClick={() => dismissError(key)}>
                    Dismiss
                  </Button>
                }
              >
                {conversation.sendError}
              </Alert>
            ) : null}
            <Composer
              value={conversation.draft}
              onChange={(draft) => setDraft(key, draft)}
              onSubmit={() => void submit()}
              onStop={() => stop(key)}
              pending={conversation.pending}
              disabled={conversation.status !== 'ready'}
            />
          </div>
        </div>
      </div>

      {inspectorOpen && docked ? <RetrievalInspector retrieval={inspected?.retrieval ?? null} citations={inspected?.citations ?? []} onClose={() => setInspectorOpen(false)} /> : null}
      <Sheet open={inspectorOpen && !docked} onOpenChange={setInspectorOpen}>
        <SheetContent title="Retrieval inspector" description="Passages ranked by similarity for this answer.">
          {inspected?.retrieval ? <RetrievalPassages retrieval={inspected.retrieval} citations={inspected.citations} /> : <p className="text-xs text-muted">Ask a question to see the passages it was built from.</p>}
        </SheetContent>
      </Sheet>

      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetContent title="Conversations" description="Saved conversations, most recent first." bodyClassName="p-0">
          <SessionList activeId={sessionId} newChatActive={sessionId === null} onNavigate={() => setListOpen(false)} className="h-full" />
        </SheetContent>
      </Sheet>

      <CitationSheet citation={openCitation} onClose={() => setOpenCitation(null)} />
    </div>
  );
}
