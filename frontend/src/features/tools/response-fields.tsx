import {X} from 'lucide-react';
import {useRef, useState} from 'react';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {responseFields} from './connection-input';

/** Include the last typed name on submit even if the user didn't press Enter. */
export function ResponseFields({onEdit, initial = []}: {onEdit: () => void; initial?: string[]}) {
  const input = useRef<HTMLInputElement>(null);
  const [tags, setTags] = useState<string[]>(initial);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string>();
  const value = [...tags, ...(draft.trim() ? [draft] : [])].join(',');

  function update(next: string[]) {
    onEdit();
    setError(undefined);
    setTags(next);
    input.current?.focus();
  }

  function add() {
    if (!draft.trim()) return;
    try {
      update(responseFields(value));
      setDraft('');
    } catch (caught) {
      if (!(caught instanceof Error)) throw caught;
      setError(caught.message);
    }
  }

  return (
    <Field label="Allowed response fields" error={error}
      info="Press Enter to add a field or paste a comma-separated list. Named fields share top-level text, numbers and booleans. * alone shares the whole reply, including any private data in it.">
      {props => (
        <>
          <input type="hidden" name="fields" value={value} />
          <Input {...props} ref={input} required={!tags.length} placeholder={tags.length ? 'Add another field' : 'status, expected_delivery'} value={draft}
            onChange={event => { setDraft(event.target.value); setError(undefined); }}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                add();
              }
            }}
            trailing={<Button type="button" size="xs" variant="ghost" disabled={!draft.trim()} onClick={add}>Add</Button>} />
          <div aria-live="polite" className="flex flex-wrap gap-1.5 empty:hidden">
            {tags.map(tag => (
              <span key={tag} className="inline-flex max-w-full items-center rounded-full bg-primary/8 pl-3 text-xs text-primary">
                <span className="break-all font-mono">{tag}</span>
                <Button type="button" size="icon-sm" variant="ghost" className="size-7 text-primary" aria-label={'Remove field ' + tag}
                  onClick={() => update(tags.filter(item => item !== tag))}><X aria-hidden /></Button>
              </span>
            ))}
          </div>
        </>
      )}
    </Field>
  );
}
