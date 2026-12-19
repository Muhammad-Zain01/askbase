import {useEffect, useRef, type FormEvent, type KeyboardEvent} from 'react';
import {ArrowUp, Square} from 'lucide-react';
import {cn} from '@/lib/cn';
import {Button} from '@/ui/button';
import {Kbd} from '@/ui/kbd';
import {MAX_QUESTION_LENGTH} from './conversation';

const MAX_HEIGHT = 200;

/**
 * The question box: Enter sends, Shift+Enter adds a line. It grows with the text up to a limit. `disabled` locks it
 * while the conversation cannot take a question (its messages are still loading, say).
 */
export function Composer({value, onChange, onSubmit, onStop, pending, disabled = false, focusOnLoad = true}: {value: string; onChange: (value: string) => void; onSubmit: () => void; onStop: () => void; pending: boolean; disabled?: boolean; focusOnLoad?: boolean}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const canSend = value.trim().length > 0 && !pending && !disabled;

  useEffect(() => {
    const element = textarea.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  // Focus the box whenever it becomes usable (on arrival, and once a conversation has loaded).
  useEffect(() => {
    if (focusOnLoad && !disabled) textarea.current?.focus();
  }, [disabled, focusOnLoad]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSend) onSubmit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  };

  return (
    <form onSubmit={submit} className="@container rounded-lg border border-border bg-surface shadow-xs focus-within:border-accent">
      <label htmlFor="question" className="sr-only">
        Your question
      </label>
      <textarea
        id="question"
        ref={textarea}
        rows={1}
        maxLength={MAX_QUESTION_LENGTH}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Ask a question…"
        className="block max-h-[200px] min-h-9 w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-sm outline-none placeholder:text-muted/80"
      />
      <div className="flex items-center justify-end gap-3 px-2.5 pb-2 text-2xs text-muted">
        <span className="mr-auto hidden min-w-0 items-center gap-1 @min-[40rem]:flex">
          <Kbd>Enter</Kbd> to send
        </span>
        <span className={cn('ml-auto tabular-nums', value.length < MAX_QUESTION_LENGTH * 0.8 && 'sr-only', value.length >= MAX_QUESTION_LENGTH && 'text-warning')}>
          {value.length} / {MAX_QUESTION_LENGTH}
        </span>
        {pending ? <Button key="stop" type="button" size="icon-sm" onClick={onStop} aria-label="Stop answer"><Square aria-hidden /></Button>
          : <Button key="send" type="submit" size="icon-sm" disabled={!canSend} aria-label="Send question"><ArrowUp aria-hidden /></Button>}
      </div>
    </form>
  );
}
