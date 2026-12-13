import {useEffect, useRef, type FormEvent, type KeyboardEvent} from 'react';
import {ArrowUp} from 'lucide-react';
import {cn} from '@/lib/cn';
import {Button} from '@/ui/button';
import {controlBox} from '@/ui/input';
import {Kbd} from '@/ui/kbd';
import {MAX_QUESTION_LENGTH} from './conversation';

const MAX_HEIGHT = 200;

/**
 * The question box: Enter sends, Shift+Enter adds a line. It grows with the text up to a limit. `disabled` locks it
 * while the conversation cannot take a question (its messages are still loading, say).
 */
export function Composer({value, onChange, onSubmit, pending, disabled = false}: {value: string; onChange: (value: string) => void; onSubmit: () => void; pending: boolean; disabled?: boolean}) {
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
    if (!disabled) textarea.current?.focus();
  }, [disabled]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSend) onSubmit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
  };

  return (
    <form onSubmit={submit}>
      <div className={cn(controlBox, 'flex items-end gap-2 rounded-lg p-2.5 pl-4 shadow-xs')}>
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
          className="block max-h-[200px] min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2 text-[15px] leading-6 outline-none placeholder:text-muted/80"
        />
        <Button type="submit" size="icon" className="rounded-full" disabled={!canSend} loading={pending} aria-label="Send question">
          {pending ? null : <ArrowUp aria-hidden />}
        </Button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-3 px-1 text-2xs text-muted">
        <span className="hidden items-center gap-1 sm:flex">
          <Kbd>Enter</Kbd> to send, <Kbd>Shift</Kbd>+<Kbd>Enter</Kbd> for a new line
        </span>
        <span className={cn('ml-auto tabular-nums', value.length >= MAX_QUESTION_LENGTH && 'text-warning')}>
          {value.length} / {MAX_QUESTION_LENGTH}
        </span>
      </div>
    </form>
  );
}
