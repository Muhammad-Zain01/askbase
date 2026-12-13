import {useEffect, useRef, useState} from 'react';
import {Link, useNavigate, useParams} from 'react-router';
import {History, MessagesSquare, Upload} from 'lucide-react';
import {useChat, useConversation} from '@/features/chat/chat-context';
import {chatPath} from '@/features/chat/chat-path';
import {CitationSheet} from '@/features/chat/citation-sheet';
import {Composer} from '@/features/chat/composer';
import {NEW_CONVERSATION, type Conversation} from '@/features/chat/conversation-store';
import {MessagesSkeleton, MessageView, PendingAnswer} from '@/features/chat/message-view';
import {useDocuments} from '@/features/documents/documents-context';
import {TargetSelect} from '@/features/releases/target-select';
import {SessionList} from '@/features/sessions/session-list';
import {useSessions} from '@/features/sessions/sessions-context';
import type {Citation} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {InfoTip} from '@/ui/info-tip';
import {Sheet, SheetContent} from '@/ui/sheet';

/** Shown in a new conversation before its first question. */
function StartHere() {
  const {summary: library, documents} = useDocuments();
  const hasDocuments = documents === null || library.ready > 0;
  return (
    <div className="flex flex-1 items-center justify-center">
      <EmptyState
        icon={<MessagesSquare aria-hidden />}
        title="Ask about your documents"
        description={
          hasDocuments
            ? 'Answers include links to the passages they use. You can return to this conversation later.'
            : 'There are no documents to search yet. Add some on the Ingestion page first.'
        }
      >
        {hasDocuments ? null : (
          <Link to="/ingestion" className={buttonVariants({variant: 'outline'})}>
            <Upload aria-hidden />
            Add documents
          </Link>
        )}
      </EmptyState>
    </div>
  );
}

function ConversationBody({conversation, onRetry, onOpenCitation}: {conversation: Conversation; onRetry: () => void; onOpenCitation: (citation: Citation) => void}) {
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
    <div className="space-y-6" role="log" aria-label="Conversation" aria-live="polite">
      {conversation.messages.map((message) => (
        <MessageView key={message.id} message={message} onOpenCitation={onOpenCitation} />
      ))}
      {conversation.pending ? <PendingAnswer /> : null}
    </div>
  );
}

export function ChatPage() {
  const {sessionId = null} = useParams();
  const key = sessionId ?? NEW_CONVERSATION;
  const conversation = useConversation(key);
  const {target, setTarget, setDraft, send, dismissError, forget} = useChat();
  const {sessions} = useSessions();
  const navigate = useNavigate();
  const [openCitation, setOpenCitation] = useState<Citation | null>(null);
  const [listOpen, setListOpen] = useState(false);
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

  return (
    <div className="flex h-full min-h-0">
      <SessionList activeId={sessionId} newChatActive={sessionId === null} className="hidden w-60 shrink-0 border-r border-border bg-background xl:w-68 lg:flex" />

      <div className="flex min-w-0 flex-1 flex-col bg-surface">
        <header className="flex h-16 shrink-0 items-center gap-2 border-b border-border px-4 sm:px-8">
          <h1 className="truncate text-base font-semibold">{title}</h1>
          <InfoTip label="chat answers" side="bottom">
            <p>Answers come only from your indexed documents, with the passages they are based on. Choose the draft to ask the working copy, or a release to ask exactly what was published.</p>
          </InfoTip>
          <div className="ml-auto w-32 shrink-0 sm:w-44">
            <TargetSelect aria-label="Answer from" value={target} onValueChange={setTarget} />
          </div>
          <Button variant="outline" size="sm" aria-label="Conversations" className="lg:hidden" onClick={() => setListOpen(true)}>
            <History aria-hidden />
            <span className="hidden sm:inline">Conversations</span>
          </Button>
        </header>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-8">
            <ConversationBody conversation={conversation} onRetry={() => forget(key)} onOpenCitation={setOpenCitation} />
          </div>
        </div>

        <div className="shrink-0 bg-surface px-4 pb-5 pt-3 sm:px-8">
          <div className="mx-auto max-w-3xl space-y-3">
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
              pending={conversation.pending}
              disabled={conversation.status !== 'ready'}
            />
          </div>
        </div>
      </div>

      <Sheet open={listOpen} onOpenChange={setListOpen}>
        <SheetContent title="Conversations" description="Saved conversations, most recent first." bodyClassName="p-0">
          <SessionList activeId={sessionId} newChatActive={sessionId === null} onNavigate={() => setListOpen(false)} className="h-full" />
        </SheetContent>
      </Sheet>

      <CitationSheet citation={openCitation} onClose={() => setOpenCitation(null)} />
    </div>
  );
}
