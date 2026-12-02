import {useRef, useState, type FormEvent, type KeyboardEvent} from 'react';
import {Link} from 'react-router';
import {LoaderCircle, Pencil, Trash2} from 'lucide-react';
import {chatPath} from '@/features/chat/chat-path';
import {errorMessage, MAX_SESSION_TITLE, type ChatSession} from '@/lib/api';
import {cn} from '@/lib/cn';
import {formatRelative} from '@/lib/format';
import {Button} from '@/ui/button';
import {toast} from '@/ui/toast';
import {Tooltip} from '@/ui/tooltip';

interface SessionItemProps {
  session: ChatSession;
  active: boolean;
  /** True while an answer is being generated in this conversation. */
  answering: boolean;
  onOpen?: () => void;
  onRename: (title: string) => Promise<void>;
  onDelete: () => void;
}

/** One saved conversation in the list: opens it, and can be renamed in place or deleted. */
export function SessionItem({session, active, answering, onOpen, onRename, onDelete}: SessionItemProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(session.title);
  const [saving, setSaving] = useState(false);
  // Enter, Escape and leaving the field can all end an edit, and leaving can follow the other two (the field is
  // disabled or removed). Only the first one counts.
  const settled = useRef(false);

  const startEditing = () => {
    settled.current = false;
    setTitle(session.title);
    setEditing(true);
  };

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    if (settled.current) return;
    settled.current = true;
    const next = title.trim();
    // Nothing to save, or nothing left: keep the old title.
    if (!next || next === session.title) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await onRename(next);
      setEditing(false);
    } catch (error) {
      toast.error(`Could not rename: ${errorMessage(error)}`);
      settled.current = false;
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    settled.current = true;
    setEditing(false);
  };

  if (editing) {
    return (
      <li>
        <form onSubmit={(event) => void save(event)} className="flex h-9 items-center gap-1.5 rounded-md border border-primary bg-surface px-2 shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_18%,transparent)]">
          <label htmlFor={`title-${session.id}`} className="sr-only">
            Conversation title
          </label>
          <input
            id={`title-${session.id}`}
            autoFocus
            value={title}
            maxLength={MAX_SESSION_TITLE}
            disabled={saving}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={onKeyDown}
            onBlur={() => void save()}
            onFocus={(event) => event.target.select()}
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          {saving ? <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted" aria-label="Saving" /> : null}
        </form>
      </li>
    );
  }

  return (
    <li className="group relative">
      <Link
        to={chatPath(session.id)}
        onClick={onOpen}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'focus-ring flex flex-col rounded-md border px-2.5 py-1.5 pr-16 transition-colors',
          active ? 'border-border bg-surface shadow-xs' : 'border-transparent hover:bg-fg/5',
        )}
      >
        <span className={cn('truncate text-sm', active ? 'font-medium text-fg' : 'text-fg/85')} title={session.title}>
          {session.title}
        </span>
        <span className="flex items-center gap-1 text-2xs text-muted">
          {answering ? (
            <>
              <LoaderCircle className="size-3 animate-spin text-primary" aria-hidden />
              Generating answer…
            </>
          ) : (
            formatRelative(session.updatedAt)
          )}
        </span>
      </Link>
      <div className="absolute right-1 top-1/2 flex -translate-y-1/2 gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <Tooltip label="Rename">
          <Button variant="ghost" size="icon-sm" aria-label={`Rename “${session.title}”`} onClick={startEditing}>
            <Pencil aria-hidden />
          </Button>
        </Tooltip>
        <Tooltip label={answering ? 'Wait for the answer to finish' : 'Delete'}>
          {/* A disabled button gets no pointer events, so the tooltip sits on a wrapper. */}
          <span>
            <Button variant="ghost" size="icon-sm" aria-label={`Delete “${session.title}”`} onClick={onDelete} disabled={answering} className="hover:text-danger">
              <Trash2 aria-hidden />
            </Button>
          </span>
        </Tooltip>
      </div>
    </li>
  );
}
