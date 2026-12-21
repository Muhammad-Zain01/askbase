import {Plus, X} from 'lucide-react';
import type {Method} from '@/lib/api/tools';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {InfoTip} from '@/ui/info-tip';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {nextId, PARAMETER_TYPES, requestPreview, sendsBody, type Parameter} from './connection-input';

/** Secret header rows. A name in `saved` may be left without a value, which keeps the stored one. */
export function HeaderRows({ids, saved = {}, onChange}: {ids: number[]; saved?: Record<number, string>; onChange: (ids: number[]) => void}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1">
        <p className="text-xs font-medium">Secret headers</p>
        <InfoTip label="Secret headers">The key the service needs. For a bearer token, use the name Authorization with the value Bearer your-token. Use a shared key, never a personal one. It is stored encrypted and never shown again.</InfoTip>
      </div>
      {ids.map((id, index) => (
        <div key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <Field className="min-w-0" label="Header name"><Input name={'header' + id} defaultValue={saved[id]} required maxLength={40} pattern="[A-Za-z][A-Za-z0-9\-]*" placeholder="Authorization" /></Field>
          <Field className="col-span-2 min-w-0" label="Secret value"><Input name={'secret' + id} type="password" required={!saved[id]} maxLength={2048} autoComplete="new-password" placeholder={saved[id] ? 'Saved. Leave empty to keep it.' : undefined} /></Field>
          <Button type="button" variant="ghost" size="icon" className="col-start-2 row-start-1" aria-label={'Remove header ' + (index + 1)} onClick={() => onChange(ids.filter((other) => other !== id))}><X /></Button>
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={ids.length >= 5} onClick={() => onChange([...ids, nextId(ids)])}>
        <Plus aria-hidden />Add header
      </Button>
    </div>
  );
}

/** Parameter rows with the request they produce. `samples` asks for the value a new read is tried with. */
export function ParameterRows({method, url, rows, names, samples, onRows, onNames}: {
  method: Method;
  url: string;
  rows: Parameter[];
  names: Record<number, string>;
  samples: boolean;
  onRows: (rows: Parameter[]) => void;
  onNames: (names: Record<number, string>) => void;
}) {
  const preview = requestPreview(method, url.trim(), rows.map((row) => ({...row, name: names[row.id]?.trim() ?? ''})));
  return (
    <div className="@container space-y-3">
      {rows.map(({id, type, place, optional}, index) => (
        <div key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t border-border pt-3 first:border-0 first:pt-0 @sm:grid-cols-[minmax(0,1fr)_7rem_minmax(0,1fr)_auto]">
          <Field className={method === 'DELETE' ? 'min-w-0 @sm:col-span-2' : 'min-w-0'} label="Name" info="The key your service expects, such as email. In a body, a dot goes inside an object: name.firstName. The assistant reads this name to decide which value goes here.">
            {(props) => <Input {...props} name={'key' + id} required placeholder="email" value={names[id] ?? ''} onChange={(event) => onNames({...names, [id]: event.target.value})} />}
          </Field>
          <div className="col-span-2 grid grid-cols-[7rem_minmax(0,1fr)] gap-2 @sm:contents">
            <Field className="flex min-w-0 flex-col space-y-0 gap-2" label="Type" info="string is text, integer a whole number, number a decimal. Only a GET can take true or false.">{(props) => <Select {...props} value={type}
              options={PARAMETER_TYPES.filter((value) => method === 'GET' || value !== 'boolean').map((value) => ({value, label: value}))} onValueChange={(value) => {
                const next = PARAMETER_TYPES.find((t) => t === value);
                if (next) onRows(rows.map((row) => row.id === id ? {...row, type: next} : row));
              }} />}</Field>
            {sendsBody(method) && <Field className="flex min-w-0 flex-col space-y-0 gap-2" label="Sent in" info="Body puts the value in the JSON sent to the service. Query adds it to the address, such as ?email=…">{(props) => <Select {...props} value={place}
              options={[{value: 'body', label: 'Body'}, {value: 'query', label: 'Query'}]}
              onValueChange={(value) => onRows(rows.map((row) => row.id === id ? {...row, place: value === 'query' ? 'query' : 'body'} : row))} />}</Field>}
            {samples && method === 'GET' && <Field className="min-w-0" label="Test value" info="Sent once, now, to test the request.">{(props) => <Input {...props} name={'sample' + id} required={!optional} maxLength={500} />}</Field>}
          </div>
          <Button type="button" variant="ghost" size="icon" className="col-start-2 row-start-1 @sm:col-start-4" aria-label={'Remove parameter ' + (index + 1)} onClick={() => onRows(rows.filter((r) => r.id !== id))}><X /></Button>
          {!url.includes(`{${names[id] ?? ''}}`) && (
            <label className="col-span-full flex w-fit items-center gap-2 text-xs">
              <Checkbox checked={!!optional} onCheckedChange={(checked) => onRows(rows.map((row) => row.id === id ? {...row, optional: checked === true} : row))} />
              Optional: send it only when the user gives a value
            </label>
          )}
        </div>
      ))}
      <p className="text-xs text-muted">
        Each parameter is a value the assistant takes from the user's message.
        {method !== 'GET' && ' For a change, the user has to write the exact value.'} A name written as {'{name}'} in the URL goes in the path.
      </p>
      {preview && (
        <div className="space-y-1">
          <p className="text-xs font-medium">What gets sent</p>
          <pre className="overflow-x-auto rounded-md border border-border bg-canvas p-3 font-mono text-2xs">{preview}</pre>
        </div>
      )}
      <Button type="button" variant="outline" size="sm" disabled={rows.length >= 12} onClick={() => onRows([...rows, {id: nextId(rows.map((row) => row.id)), type: 'string', place: sendsBody(method) ? 'body' : 'query'}])}>
        <Plus aria-hidden />Add parameter
      </Button>
    </div>
  );
}
