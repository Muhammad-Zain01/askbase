import {useEffect, useRef, useState} from 'react';
import {Link, useNavigate, useParams} from 'react-router';
import {History, PanelRight} from 'lucide-react';
import {useChat, useConversation} from '@/features/chat/chat-context';
import {chatPath} from '@/features/chat/chat-path';
import {CitationSheet} from '@/features/chat/citation-sheet';
import {Composer} from '@/features/chat/composer';
import {hasIndexedPassages, type ChatMessage} from '@/features/chat/conversation';
import {NEW_CONVERSATION, type Conversation} from '@/features/chat/conversation-store';
import {MessagesSkeleton, MessageView, PendingAnswer} from '@/features/chat/message-view';
import {RetrievalInspector, RetrievalPassages} from '@/features/chat/retrieval-inspector';
import {useMediaQuery} from '@/features/chat/use-media-query';
import {StartHere} from '@/features/chat/start-here';
import {targetLabel, targetOptions, versionLabel, versionTarget} from '@/features/versions/target';
import {useVersions} from '@/features/versions/use-versions';
import {Select} from '@/ui/select';
import {SessionList} from '@/features/sessions/session-list';
import {useSessions} from '@/features/sessions/sessions-context';
import type {Citation, ConfirmationAnswer} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {InfoTip} from '@/ui/info-tip';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Tooltip} from '@/ui/tooltip';

function ConversationBody({conversation, hasVersion, onRetry, onOpenCitation, onInspect, onConfirm, inspectedId}: {conversation: Conversation; hasVersion?: boolean; onRetry: () => void; onOpenCitation: (citation: Citation) => void; onInspect: (message: ChatMessage) => void; onConfirm: (message: ChatMessage, answer: ConfirmationAnswer) => Promise<void>; inspectedId: string | undefined}) {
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
  if (!conversation.messages.length && !conversation.pending) return <StartHere target={conversation.target} hasVersion={hasVersion} />;
  return (
    <div className="space-y-5" role="log" aria-label="Conversation" aria-live="polite">
      {conversation.messages.map((message) => (
        <MessageView key={message.id} message={message} onOpenCitation={onOpenCitation} onInspect={onInspect} onConfirm={onConfirm} inspected={message.id === inspectedId} />
      ))}
      {conversation.pending ? <PendingAnswer activity={conversation.activity} /> : null}
    </div>
  );
}

export function ChatPage() {
  const {sessionId = null} = useParams();
  const key = sessionId ?? NEW_CONVERSATION;
  const conversation = useConversation(key);
  const {target} = conversation;
  const versions = useVersions();
  const hasVersion = versions.data ? versions.data.length > 0 : undefined;
  const options = targetOptions(versions.data ?? []);
  if (hasVersion) options.splice(1, 0, {value: 'latest', label: 'Latest', detail: 'newest version'});
  const selectedVersion = target === 'latest' ? versions.data?.[0] : versions.data?.find(version => versionTarget(version.number) === target);
  const unavailable = !options.some(option => option.value === target);
  if (unavailable) options.push({value: target, label: targetLabel(target)});
  const {setTarget, setDraft, send, stop, confirm, dismissError, forget} = useChat();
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
    const savedAs = await send(key, conversation.draft, target);
    // A new conversation is saved now: give it its own address, unless the person has gone to another one.
    if (savedAs && key === NEW_CONVERSATION && shown.current === NEW_CONVERSATION) void navigate(chatPath(savedAs), {replace: true});
  };

  const title = sessionId ? (sessions?.find((session) => session.id === sessionId)?.title ?? 'Conversation') : 'New chat';

  // Keep a selection when a newer answer arrives. Only indexed answers have ranked passages.
  const inspected =
    conversation.messages.find((message) => message.id === inspectedId && hasIndexedPassages(message)) ?? conversation.messages.findLast(hasIndexedPassages);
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
            <p>Draft can use enabled tools. Latest follows the newest version. Choose a numbered version to keep asking about the same snapshot.</p>
          </InfoTip>
          <div className="ml-auto shrink-0">
            <Select aria-label="Answer from" options={options} value={target} onValueChange={value => setTarget(key, value)} disabled={conversation.pending || conversation.status !== 'ready'} className="h-8 w-36 text-xs" />
          </div>
          {inspected && <Tooltip label="Retrieval inspector">
            <Button variant="ghost" size="icon-sm" aria-label="Retrieval inspector" aria-pressed={inspectorOpen} className={inspectorOpen ? 'bg-primary/8 text-primary' : undefined} onClick={() => setInspectorOpen(!inspectorOpen)}>
              <PanelRight aria-hidden />
            </Button>
          </Tooltip>}
        </header>
        <p className="shrink-0 border-b border-border bg-surface-alt px-4 py-1.5 text-xs text-muted wrap-anywhere">
          <span className="font-medium text-fg">{selectedVersion ? versionLabel(selectedVersion) : targetLabel(target)}</span>
          {target === 'latest' && ' · Follows future publishes'} · Changing the selection affects future replies only.
        </p>
        <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col gap-5 px-4 py-5">
            <ConversationBody conversation={conversation} hasVersion={hasVersion} onRetry={() => forget(key)} onOpenCitation={setOpenCitation} onInspect={inspect} onConfirm={(message, answer) => confirm(key, message.id, answer)} inspectedId={inspected?.id} />
          </div>
        </div>

        <div className="shrink-0 px-4 pb-3 pt-2">
          <div className="mx-auto max-w-[720px] space-y-2">
            {versions.error && (
              <Alert tone="danger" action={<Button variant="outline" size="xs" onClick={versions.reload}>Try again</Button>}>Could not load versions.</Alert>
            )}
            {unavailable && versions.data && <Alert tone="warning">This target is unavailable. Choose another one to continue.</Alert>}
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
              disabled={conversation.status !== 'ready' || unavailable}
            />
          </div>
        </div>
      </div>

      {inspected && inspectorOpen && docked ? <RetrievalInspector retrieval={inspected?.retrieval ?? null} citations={inspected?.citations ?? []} onClose={() => setInspectorOpen(false)} /> : null}
      <Sheet open={!!inspected && inspectorOpen && !docked} onOpenChange={setInspectorOpen}>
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
