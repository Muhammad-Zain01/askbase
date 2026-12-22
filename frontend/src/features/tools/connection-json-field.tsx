import {Copy} from 'lucide-react';
import {Button} from '@/ui/button';
import {Field} from '@/ui/input';
import {Textarea} from '@/ui/textarea';
import {toast} from '@/ui/toast';
import {JSON_PROMPT} from './connection-json';

/** The whole connection as text, and the prompt that has an AI assistant write it. */
export function ConnectionJsonField({value, error, onChange}: {value: string; error: string; onChange: (value: string) => void}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(JSON_PROMPT);
      toast('Prompt copied');
    } catch {
      toast.error('Could not copy the prompt. Allow clipboard access and try again.');
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-60 text-xs text-muted">Copy the prompt into any AI assistant, add the service’s API documentation, and paste its reply here.</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()}><Copy aria-hidden />Copy prompt</Button>
      </div>
      <Field label="Connection JSON" error={error || undefined} hint="Never paste a key or token here. The form asks for each secret value."
        info="The same details as the form. A change in one shows in the other when you switch.">
        {(props) => <Textarea {...props} rows={18} spellCheck={false} autoCapitalize="off" autoCorrect="off" className="font-mono"
          placeholder="Paste the JSON here" value={value} onChange={(event) => onChange(event.target.value)} />}
      </Field>
    </div>
  );
}
