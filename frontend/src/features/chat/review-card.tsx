import {useRef, useState} from 'react';
import type {Outcome, Review} from '@/lib/api/review';
import {Alert} from '@/ui/alert';
import {Field, Input} from '@/ui/input';
import {Button} from '@/ui/button';

export function ReviewCard({review}: {review: Review}) {
  const [state, setState] = useState<Outcome>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [editing, setEditing] = useState(false);

  async function decide(action: Parameters<Review>[0], inputs?: Record<string, string | number>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      setState(await review(action, state?.status === 'pending' ? state.approval : undefined, inputs));
      setEditing(false);
    } catch {
      if (action === 'confirm' || action === 'status') setState({status: 'unknown'});
      else if (action === 'revise') setError('Check the required values and their formats, then review again.');
      else setError('Review unavailable. Check your access or ask again after this request expires.');
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }

  return <section className="mt-3 space-y-3 rounded-lg border border-border bg-surface p-4 text-sm" aria-label="Review change" aria-live="polite">
    {!state && <Button loading={busy} onClick={() => void decide('review')}>Review details</Button>}
    {state?.status === 'pending' && <>
      <h4 className="font-semibold">{state.label} · {state.action === 'rpc' ? 'Run function' : state.action === 'insert' ? 'Add one record' : 'Update one record'}</h4>
      <dl className="space-y-1 break-words">
        {state.filters.map(f => <div key={f.name + f.op}><dt className="inline text-muted">Match {f.name} ({f.op}) </dt><dd className="inline">{String(f.value)}</dd></div>)}
        {Object.entries(state.values).map(([key, value]) => <div key={key}><dt className="inline text-muted">{key} </dt>
          <dd className="inline whitespace-pre-wrap">{value === '' ? '(empty)' : String(value)}</dd></div>)}
      </dl>
      {(state.missing || editing) && <form className="space-y-2" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const entries = state.fields.flatMap(field => {
          const value = String(data.get(field.name) ?? '');
          return !field.required && !value ? [] : [[field.name, field.type === 'string' ? value : Number(value)]];
        });
        void decide('revise', Object.fromEntries(entries));
      }}>
        {state.fields.map(f => <Field key={f.name} label={f.name} optional={!f.required}>
          <Input name={f.name} defaultValue={String(state.inputs[f.name] ?? '')} required={f.required} maxLength={500}
            type={f.type === 'string' ? 'text' : 'number'} step={f.type === 'integer' ? '1' : 'any'} />
        </Field>)}
        <Button variant="outline" disabled={busy} type="submit">Review updated details</Button>
      </form>}
      <p className="text-xs text-muted">Confirm only if these details are correct. Use Edit details to make corrections. This request expires after five minutes.</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => void decide('cancel')}>Cancel</Button>
        {!state.missing && !editing && <>
          {state.fields.length > 0 && <Button variant="outline" disabled={busy} onClick={() => setEditing(true)}>Edit details</Button>}
          <Button disabled={busy} onClick={() => void decide('confirm')}>Confirm change</Button>
        </>}
      </div>
    </>}
    {state?.status === 'completed' && <>
      <p className="font-medium">Change confirmed</p>
      {state.rows.map(row => Object.entries(row).map(([key, value]) => <p key={key} className="break-words">{key} · {String(value)}</p>))}
    </>}
    {state?.status === 'unknown' && <>
      <Alert tone="warning">Outcome unknown. Check the business system before making another request.</Alert>
      <Button variant="outline" loading={busy} onClick={() => void decide('status')}>Check status</Button>
    </>}
    {state?.status === 'expired' && 'Request expired. No change sent.'}
    {state?.status === 'declined' && 'Cancelled. No change sent.'}
    {state?.status === 'rejected' && 'No change was made. Check the current record or ask for available slots again.'}
    {error && <Alert tone="danger">{error}</Alert>}
  </section>;
}
