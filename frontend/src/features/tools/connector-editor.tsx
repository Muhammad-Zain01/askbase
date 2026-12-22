import {useLayoutEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {useLocation, useNavigate} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {METHODS, updateConnector, type Connector, type ParameterType} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {toast} from '@/ui/toast';
import {PARAMETER_TYPES, readParameters, responseFields, rowsFor, secretHeaders, type ApiRows, type Parameter} from './connection-input';
import {ConnectionJsonField} from './connection-json-field';
import {HeaderRows, ParameterRows} from './request-fields';
import {ResponseFields} from './response-fields';
import {useConnection} from './use-connection';

/** The saved connection as form state. */
function saved(item: Connector) {
  const tool = item.tools[0];
  const properties = (tool?.parameters as {properties?: Record<string, {type?: string}>; required?: string[]} | undefined)?.properties ?? {};
  const required = (tool?.parameters as {required?: string[]} | undefined)?.required;
  const entries = Object.entries(properties);
  return {
    method: tool?.method ?? 'GET',
    description: tool?.description ?? '',
    names: Object.fromEntries(entries.map(([name], index) => [index + 1, name])),
    rows: entries.map(([name, {type}], index): Parameter => ({
      id: index + 1,
      type: PARAMETER_TYPES.find((value): value is ParameterType => value === type) ?? 'string',
      place: item.body.includes(name) ? 'body' : 'query',
      optional: !!required && !required.includes(name),
    })),
    headers: item.headers.map((_, index) => index + 1),
    url: item.url,
    fields: item.fields,
    savedHeaders: Object.fromEntries(item.headers.map((name, index) => [index + 1, name])),
  };
}

/**
 * Every part of a saved Custom API, editable in place. Nothing is sent to the service while saving. The JSON tab shows
 * the unsaved form as text, and leaving it or saving there puts the edited text back into the form.
 */
export function ConnectorEditor({item, reload, section}: {item: Connector; reload: () => void; section: string}) {
  const org = useOrgId();
  const navigate = useNavigate();
  const {search} = useLocation();
  const [initial] = useState(() => saved(item));
  const [method, setMethod] = useState(initial.method);
  const connection = useConnection({method, setMethod, initial});
  const {url, setUrl, rows, setRows, names, setNames, headers, setHeaders, fields} = connection;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const inJson = section === 'json';
  const open = useRef(false);

  useLayoutEffect(() => {
    if (inJson === open.current) return;
    if (inJson) connection.write();
    else if (!connection.apply()) {
      // Text that cannot be read keeps its tab open, with the problem beside it.
      void navigate({search, hash: '#json'}, {replace: true, preventScrollReset: true});
      return;
    }
    open.current = inJson;
  });

  async function save(form: FormData, {method, parameters: rows, headers}: ApiRows) {
    if (busy) return;
    setBusy(true);
    setError('');
    const read = (key: string) => String(form.get(key) ?? '').trim();
    const url = read('url');
    try {
      const {parameters, query, body, optional} = readParameters(form, url, method, rows, false);
      const secrets = secretHeaders(form, headers);
      const updated = await updateConnector(org, item.id, {
        kind: 'api', revision: item.revision, shared: true, method, url, name: read('name'),
        description: read('description'), parameters, query, body, optional, fields: responseFields(read('fields')),
        headers: Object.fromEntries(Object.entries(secrets).filter(([, value]) => value)),
        keep: Object.keys(secrets).filter((name) => !secrets[name]),
      });
      const off = item.tools.some((tool) => tool.enabled) && !updated.tools.some((tool) => tool.enabled);
      toast.success(off ? 'Saved. The tool was switched off, so switch it on again.' : 'Saved');
      reload();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  /** A mistake on another tab opens that tab, where the browser can point at it. */
  function submit(form: HTMLFormElement) {
    const current = inJson ? flushSync(() => connection.apply()) : connection.current;
    if (!current) return;
    const invalid = [...form.querySelectorAll('input')].find((field) => !field.checkValidity());
    if (!invalid) return void save(new FormData(form), current);
    const target = invalid.closest('[data-section]')?.getAttribute('data-section');
    void navigate({search, hash: '#' + target}, {preventScrollReset: true});
    setTimeout(() => invalid.reportValidity());
  }

  return (
    <form ref={connection.form} noValidate hidden={section === 'test'} onChange={() => setError('')} onSubmit={(event) => { event.preventDefault(); submit(event.currentTarget); }}>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <Card data-section="details" hidden={section !== 'details'}>
          <CardHeader title="Details" />
          <div className="space-y-4 p-(--pad)">
            <Field label="Connection name">
              <Input name="name" defaultValue={item.name} required maxLength={48} pattern="[a-zA-Z0-9][a-zA-Z0-9 ._\(\)\-]*" />
            </Field>
            <Field label="When to use this tool" info="The assistant reads this to decide whether to call the tool.">
              {(props) => <Input {...props} name="description" defaultValue={initial.description} required minLength={3} maxLength={400} />}
            </Field>
          </div>
        </Card>
        <Card data-section="request" hidden={section !== 'request'}>
          <CardHeader title="Request" />
          <div className="space-y-4 p-(--pad)">
            <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]">
              <Field label="Method" info="GET reads data. POST, PUT, PATCH and DELETE change it.">{(props) => <Select {...props} value={method}
                options={METHODS.map((value) => ({value, label: value}))} onValueChange={(value) => {
                  const next = METHODS.find((m) => m === value);
                  if (!next) return;
                  setRows(rowsFor(rows, method, next));
                  setMethod(next);
                }} />}</Field>
              <Field label="Endpoint URL" info="The full address without a ?query. Write {number} as a whole part of the path to fill it from a parameter.">
                {(props) => <Input {...props} name="url" type="url" required maxLength={1000} value={url} onChange={(event) => setUrl(event.target.value)} />}
              </Field>
            </div>
            <HeaderRows ids={headers} saved={initial.savedHeaders} onChange={setHeaders} />
          </div>
        </Card>
        <Card data-section="parameters" hidden={section !== 'parameters'}>
          <CardHeader title="Parameters" info="One for each value the service needs." />
          <div className="p-(--pad)">
            <ParameterRows method={method} url={url} rows={rows} names={names} samples={false} onRows={setRows} onNames={setNames} />
          </div>
        </Card>
        <Card data-section="response" hidden={section !== 'response'}>
          <CardHeader title="Response" info="What the assistant may read from the reply." />
          <div className="p-(--pad)">
            <ResponseFields key={fields.key} initial={fields.initial} onEdit={() => setError('')} />
          </div>
        </Card>
        <Card data-section="json" hidden={!inJson}>
          <CardHeader title="JSON" />
          <div className="p-(--pad)">
            <ConnectionJsonField value={connection.text} error={connection.problem} onChange={connection.edit} />
          </div>
        </Card>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted">Changing the request or response switches the tool off. Versions keep it only after you publish again.</p>
          <div className="ml-auto flex gap-2">
            {inJson && connection.edited && <Button type="button" variant="outline" onClick={connection.write}>Discard JSON</Button>}
            <Button type="submit" loading={busy}>Save changes</Button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
