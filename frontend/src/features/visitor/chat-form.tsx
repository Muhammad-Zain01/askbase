import {useRef, useState, type FormEvent} from 'react';
import type {VisitorFormField} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {formMessage, type FormResult, type FormValues} from './form-message';

/** The values a reply asks for. The chat keeps `values`, so a message that could not be sent loses nothing. */
export function ChatForm({fields, values, onChange, onSubmit}: {
  fields: VisitorFormField[]; values: FormValues; onChange: (values: FormValues) => void; onSubmit: (message: string) => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [result, setResult] = useState<FormResult>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = formMessage(fields, values);
    setResult(next);
    if (next.message !== undefined) return onSubmit(next.message);
    const invalid = fields.findIndex(({label}) => next.errors[label]);
    if (invalid >= 0) form.current?.querySelectorAll('input')[invalid]?.focus();
  };

  return (
    <form ref={form} onSubmit={submit} noValidate aria-label="Your details" className="@container max-w-sm animate-rise space-y-3 rounded-lg border border-border bg-surface p-3">
      <div className="grid gap-3 @2xs:grid-cols-2">
        {fields.map(({label, type, required}) => (
          <Field key={label} label={label} optional={!required} error={result?.errors?.[label]} className="space-y-1 @2xs:last:odd:col-span-2">
            {(props) => (
              <Input {...props} className="h-8 px-2.5" aria-required={required} maxLength={500} value={values[label] ?? ''}
                inputMode={type === 'string' ? undefined : type === 'integer' ? 'numeric' : 'decimal'}
                onChange={(event) => { onChange({...values, [label]: event.target.value}); setResult(undefined); }} />
            )}
          </Field>
        ))}
      </div>
      {result?.error ? <Alert tone="danger">{result.error}</Alert> : null}
      <Button type="submit" size="sm">Submit</Button>
    </form>
  );
}
