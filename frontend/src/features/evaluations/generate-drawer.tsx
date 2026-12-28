import {useState, type FormEvent} from 'react';
import {useDocuments} from '@/features/documents/documents-context';
import {errorMessage} from '@/lib/api/http';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';
import {Skeleton} from '@/ui/skeleton';
import {MAX_GENERATED, parseCount} from './question-values';

/** Chooses the documents to write questions from, and how many to write. */
export function GenerateDrawer({onGenerate, onClose}: {
  onGenerate: (documentIds: string[], count: number) => Promise<void>;
  onClose: () => void;
}) {
  const {documents, error: loadError} = useDocuments();
  const ready = documents?.filter((document) => document.status === 'ready') ?? [];
  /** Null means all of them, also while they load. */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const selected = chosen ?? ready.map(({id}) => id);
  const [count, setCount] = useState('10');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const number = parseCount(count);

  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (number === null) return;
    setStarting(true);
    setError('');
    try {
      await onGenerate(selected, number);
    } catch (caught) {
      setError(errorMessage(caught));
      setStarting(false);
    }
  };

  return (
    <FormSheet title="Generate questions" description="A model writes them from your documents. Model calls are paid." action="Generate"
      busy={starting} disabled={!selected.length || number === null} onSubmit={(event) => void start(event)} onClose={onClose}>
      <Field label="Number of questions" error={number === null ? `Enter a number from 1 to ${MAX_GENERATED}.` : undefined}>
        {(props) => <Input {...props} type="number" inputMode="numeric" min={1} max={MAX_GENERATED} value={count} onChange={(event) => setCount(event.target.value)} />}
      </Field>
      {documents ? ready.length ? (
        <fieldset className="min-w-0 space-y-2">
          <legend className="sr-only">Documents</legend>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">Documents <span className="font-normal tabular-nums text-muted">{selected.length} of {ready.length}</span></span>
            <Button variant="ghost" size="xs" onClick={() => setChosen(selected.length === ready.length ? [] : null)}>
              {selected.length === ready.length ? 'Clear selection' : 'Select all'}
            </Button>
          </div>
          <ul className="max-h-96 overflow-y-auto rounded-xl bg-background">
            {ready.map(({id, filename}) => (
              <li key={id} className="border-b border-border last:border-b-0">
                <label className="flex min-h-10 cursor-pointer items-start gap-2.5 px-3.5 py-2.5 text-sm hover:bg-primary/5">
                  <Checkbox className="mt-0.5" checked={selected.includes(id)}
                    onCheckedChange={(checked) => setChosen(checked === true ? [...selected, id] : selected.filter((item) => item !== id))} />
                  <span className="min-w-0 break-words">{filename}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : <Alert tone="info">Add a document or website first.</Alert>
        : loadError ? <Alert tone="danger">{loadError}</Alert> : <Skeleton className="h-40 rounded-xl" role="status" aria-label="Loading documents" />}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </FormSheet>
  );
}
