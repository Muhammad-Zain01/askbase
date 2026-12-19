import {useEffect, useRef, useState} from 'react';
import type {ChatMessage} from '@/features/chat/conversation';
import {CitationSheet} from '@/features/chat/citation-sheet';
import {Composer} from '@/features/chat/composer';
import {MessageView, PendingAnswer} from '@/features/chat/message-view';
import {askVisitorQuestion, errorMessage, isAbort, type Citation, type VisitorAddress} from '@/lib/api';
import {useVisitorPresence} from './use-visitor-presence';
import {RatingButtons} from './rating-buttons';
import {Alert} from '@/ui/alert';
import {answerMessage, userMessage} from './visitor-conversation';

/** The chat a visitor sees, on the hosted page and in the widget. It asks the version its channel serves and keeps its messages in memory. */
export function VisitorChat({channel, name, welcome, autofocus, showSources, opened: chatOpened}: {channel: VisitorAddress; welcome?: string; autofocus?: boolean; name: string; showSources: boolean; opened: boolean}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [activity, setActivity] = useState<ChatMessage['activity']>();
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), [channel]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Citation | null>(null);
  const counter = useRef(0);
  const end = useRef<HTMLDivElement>(null);
  const previousExchangeId = messages.findLast((message) => message.role === 'assistant')?.id;
  useVisitorPresence(channel, previousExchangeId, chatOpened);

  const ask = async () => {
    const question = draft.trim();
    if (!question || controller.current) return;
    setMessages((current) => [...current, userMessage(`q${counter.current++}`, question)]);
    setDraft('');
    setError(null);
    setActivity(undefined);
    controller.current = new AbortController();
    setPending(true);
    try {
      const answer = await askVisitorQuestion(channel, question, {previousExchangeId, signal: controller.current.signal, progress: setActivity});
      setMessages((current) => [...current, answerMessage(answer)]);
    } catch (caught) {
      setMessages((current) => current.slice(0, -1));
      setDraft((current) => current || question);
      if (!isAbort(caught)) setError(errorMessage(caught));
    } finally {
      controller.current = null;
      setPending(false);
      requestAnimationFrame(() => end.current?.scrollIntoView({block: 'end'}));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col gap-5 px-4 py-5">
          {messages.length === 0 && !pending ? (
            <div className="mx-auto my-auto w-full max-w-sm pb-[15vh] text-center">
              <h2 className="text-base font-medium wrap-anywhere">{welcome || `Ask ${name}`}</h2>
              <p className="mt-1 text-sm text-muted">{showSources ? 'Answers come from the published documents, with the sources they used.' : 'Answers come from the published documents.'}</p>
            </div>
          ) : (
            <div className="space-y-5" role="log" aria-label="Conversation" aria-live="polite">
              {messages.map((message) => (
                <MessageView key={message.id} message={message} name={name} onOpenCitation={setOpened} actions={message.role === 'assistant' ? <RatingButtons channel={channel} answerId={message.id} /> : undefined} />
              ))}
              {pending ? <PendingAnswer name={name} activity={activity} /> : null}
            </div>
          )}
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <div ref={end} />
        </div>
      </div>
      <div className="shrink-0 px-4 pb-3 pt-2">
        <div className="mx-auto max-w-[720px]">
          <Composer focusOnLoad={autofocus} onStop={() => controller.current?.abort()} value={draft} onChange={(value) => { setDraft(value); setError(null); }} onSubmit={() => void ask()} pending={pending} />
        </div>
      </div>
      <CitationSheet citation={opened} onClose={() => setOpened(null)} />
    </div>
  );
}
