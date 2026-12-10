import {Copy} from 'lucide-react';
import {Button} from '@/ui/button';
import {Field} from '@/ui/input';
import {toast} from '@/ui/toast';

/** Text to copy: a link, a snippet or a key. It is read-only and selects itself when focused. */
export function CopyField({label, value, hint, multiline = false}: {label: string; value: string; hint?: string; multiline?: boolean}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast('Copied');
    } catch {
      toast.error('Could not copy. Select the text and copy it instead.');
    }
  };
  return (
    <Field label={label} hint={hint}>
      {(props) => (
        <div className="flex items-start gap-2">
          {multiline ? (
            <textarea {...props} readOnly rows={3} value={value} onFocus={(event) => event.target.select()} className="focus-ring min-w-0 flex-1 resize-none rounded-md border border-border bg-surface-alt px-2.5 py-2 font-mono text-xs" />
          ) : (
            <input {...props} readOnly value={value} onFocus={(event) => event.target.select()} className="focus-ring h-(--control-h) min-w-0 flex-1 rounded-md border border-border bg-surface-alt px-2.5 font-mono text-xs" />
          )}
          <Button variant="outline" onClick={() => void copy()}>
            <Copy aria-hidden />
            Copy
          </Button>
        </div>
      )}
    </Field>
  );
}
