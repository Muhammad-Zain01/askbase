import {useRef, useState} from 'react';
import {MessagesSquare} from 'lucide-react';
import type {ChatMessage} from '@/features/chat/conversation';
import {CitationSheet} from '@/features/chat/citation-sheet';
import {Composer} from '@/features/chat/composer';
import {MessageView, PendingAnswer} from '@/features/chat/message-view';
import {askVisitorQuestion, errorMessage, type Citation} from '@/lib/api';
import {useVisitorPresence} from './use-visitor-presence';
import {RatingButtons} from './rating-buttons';
import {Alert} from '@/ui/alert';
import {EmptyState} from '@/ui/empty-state';
import {answerMessage, historyFor, userMessage} from './visitor-conversation';

/** The chat a visitor sees, on the hosted page and in the widget. It asks the live release and keeps its messages in memory. */
export function VisitorChat({orgId, name, showSources, opened: chatOpened}: {orgId: string; name: string; showSources: boolean; opened: boolean}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Citation | null>(null);
  const counter = useRef(0);
  const end = useRef<HTMLDivElement>(null);
  const previousExchangeId = messages.findLast((message) => message.role === 'assistant')?.id;
  useVisitorPresence(orgId, previousExchangeId, chatOpened);

  const ask = async () => {
    const question = draft.trim();
    if (!question || pending) return;
    const history = historyFor(messages);
    setMessages((current) => [...current, userMessage(`q${counter.current++}`, question)]);
    setDraft('');
    setError(null);
    setPending(true);
    try {
      const answer = await askVisitorQuestion(orgId, question, history, {previousExchangeId});
      setMessages((current) => [...current, answerMessage(answer)]);
    } catch (caught) {
      setMessages((current) => current.slice(0, -1));
      setDraft((current) => current || question);
      setError(errorMessage(caught));
    } finally {
      setPending(false);
      requestAnimationFrame(() => end.current?.scrollIntoView({block: 'end'}));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
        {messages.length === 0 && !pending ? (
          <div className="grid min-h-full place-items-center">
            <EmptyState icon={<MessagesSquare aria-hidden />} title={`Ask ${name}`} description={showSources ? "Answers come from the published documents, with the sources they used." : "Answers come from the published documents."} />
          </div>
        ) : (
          <div className="space-y-6" role="log" aria-label="Conversation" aria-live="polite">
            {messages.map((message) => (
              <MessageView key={message.id} message={message} onOpenCitation={setOpened} actions={message.role === 'assistant' ? <RatingButtons orgId={orgId} answerId={message.id} /> : undefined} />
            ))}
            {pending ? <PendingAnswer /> : null}
          </div>
        )}
        {error ? <Alert className="mt-4" tone="danger">{error}</Alert> : null}
        <div ref={end} />
      </div>
      <div className="p-3 sm:p-5">
        <Composer value={draft} onChange={setDraft} onSubmit={() => void ask()} pending={pending} />
      </div>
      <CitationSheet citation={opened} onClose={() => setOpened(null)} />
    </div>
  );
}
