import {useState} from 'react';
import {useNavigate} from 'react-router';
import {SquarePen} from 'lucide-react';
import {useChat} from '@/features/chat/chat-context';
import {chatPath} from '@/features/chat/chat-path';
import {conversationFor} from '@/features/chat/conversation-store';
import type {ChatSession} from '@/lib/api';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {DeleteSessionDialog} from './delete-session-dialog';
import {SessionItem} from './session-item';
import {useSessions} from './sessions-context';

/**
 * The saved conversations and the button to start a new one. Used beside the chat on wide screens and in a panel on
 * narrow ones; `onNavigate` lets the panel close after a choice.
 */
export function SessionList({activeId, newChatActive, onNavigate, className}: {activeId: string | null; newChatActive: boolean; onNavigate?: () => void; className?: string}) {
  const {sessions, error, hasMore, loadingMore, refresh, loadMore, rename, remove} = useSessions();
  const {conversations} = useChat();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState<ChatSession | null>(null);

  const startNewChat = () => {
    void navigate(chatPath(null));
    onNavigate?.();
  };

  const deleteSession = async (session: ChatSession) => {
    await remove(session.id);
    // Its messages stay in memory on purpose: forgetting them while it is still on screen (the router switches pages
    // in a transition, after this update) would make the page load it again and fail. Nothing can reach it now.
    if (session.id === activeId) void navigate(chatPath(null), {replace: true});
  };

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="shrink-0 space-y-3.5 pt-1 pb-1">
        <Button variant="outline" className="w-full bg-surface" onClick={startNewChat} aria-current={newChatActive ? 'page' : undefined}>
          <SquarePen aria-hidden />
          New chat
        </Button>
        <p className="px-2.5 text-2xs text-muted">Conversations</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">
        {error ? (
          <Alert
            tone="danger"
            className="mb-2 text-xs"
            action={
              <Button variant="ghost" size="xs" onClick={refresh}>
                Retry
              </Button>
            }
          >
            {error}
          </Alert>
        ) : null}

        {sessions === null ? (
          error ? null : (
            <div className="space-y-1" role="status" aria-label="Loading conversations">
              {Array.from({length: 5}, (_, index) => (
                <Skeleton key={index} className="h-9 rounded-lg" />
              ))}
            </div>
          )
        ) : sessions.length === 0 ? (
          <p className="px-2.5 py-2 text-xs text-muted">No conversations yet.</p>
        ) : (
          <ul className="space-y-px" aria-label="Saved conversations">
            {sessions.map((session) => (
              <SessionItem
                key={session.id}
                session={session}
                active={session.id === activeId}
                answering={conversationFor(conversations, session.id).pending}
                onOpen={onNavigate}
                onRename={(title) => rename(session.id, title)}
                onDelete={() => setDeleting(session)}
              />
            ))}
          </ul>
        )}

        {hasMore ? (
          <Button variant="ghost" size="sm" className="mt-2 w-full" loading={loadingMore} onClick={() => void loadMore()}>
            Show older conversations
          </Button>
        ) : null}
      </div>

      <DeleteSessionDialog session={deleting} onDelete={deleteSession} onClose={() => setDeleting(null)} />
    </div>
  );
}
