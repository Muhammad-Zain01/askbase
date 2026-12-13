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
        <form onSubmit={(event) => void save(event)} className="recessed flex h-8 items-center gap-1.5 rounded-md px-2 focus-within:border-accent">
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
          'focus-ring flex h-8 items-center gap-2 rounded-md px-2 text-sm transition-colors group-focus-within:pr-14 group-hover:pr-14',
          active ? 'bevel-neutral font-medium text-fg' : 'border border-transparent text-fg/75 hover:bg-fg/5 hover:text-fg',
        )}
      >
        <span className="min-w-0 flex-1 truncate" title={session.title}>
          {session.title}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-2xs font-normal text-muted">
          {answering ? (
            <>
              <LoaderCircle className="size-3 animate-spin text-muted" aria-hidden />
              <span className="sr-only">Generating answer…</span>
            </>
          ) : (
            formatRelative(session.updatedAt)
          )}
        </span>
      </Link>
      <div className="absolute right-1 top-1/2 flex -translate-y-1/2 gap-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <Tooltip label="Rename">
          <Button variant="ghost" size="xs" className="w-6 px-0" aria-label={`Rename “${session.title}”`} onClick={startEditing}>
            <Pencil aria-hidden />
          </Button>
        </Tooltip>
        <Tooltip label={answering ? 'Wait for the answer to finish' : 'Delete'}>
          {/* A disabled button gets no pointer events, so the tooltip sits on a wrapper. */}
          <span>
            <Button variant="ghost" size="xs" aria-label={`Delete “${session.title}”`} onClick={onDelete} disabled={answering} className="w-6 px-0 hover:text-danger">
              <Trash2 aria-hidden />
            </Button>
          </span>
        </Tooltip>
      </div>
    </li>
  );
}
