import {useEffect, useRef, useState} from 'react';
import {flushSync} from 'react-dom';
import {useNavigate} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {addConnector, METHODS, type ConnectorInput, type Method} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Checkbox} from '@/ui/checkbox';
import {InfoTip} from '@/ui/info-tip';
import {Field, Input} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {StepProgress} from '@/ui/step-progress';
import {connectionInput, readParameters, rowsFor, secretHeaders, type ApiRows} from './connection-input';
import {ConnectionJsonField} from './connection-json-field';
import {HeaderRows, ParameterRows} from './request-fields';
import {ResponseFields} from './response-fields';
import {CONNECTOR_STEPS} from './connector-steps';
import {connectorPath} from './tool-path';
import {useConnection} from './use-connection';

/**
 * Connects a Custom API in steps: the details, a test of the service, and the preview of what it returns. On
 * success the new connection's own page opens, with the preview, where its operations are reviewed and switched on.
 * JSON mode shows the same details as text. The form holds them, so it stays mounted, and typed secrets never leave it.
 */
export function ConnectorForm({id, kind, step, setStep, json, setJson, method, setMethod, busy, setBusy}: {
  id: string;
  kind: ConnectorInput['kind'];
  step: number;
  setStep: (step: number) => void;
  json: boolean;
  setJson: (json: boolean) => void;
  method: Method;
  setMethod: (method: Method) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const org = useOrgId();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const connection = useConnection({method, setMethod});
  const {url, setUrl, rows, setRows, names, setNames, headers, setHeaders, fields} = connection;

  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const shown = useRef(step);

  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    setError('');
    panels.current[step]?.querySelector<HTMLElement>('input, button[role="combobox"]')?.focus();
  }, [step]);

  /** The first field of a step the browser refuses. Throws when the step's values do not fit together. */
  function invalidField(index: number, form: FormData, {method, parameters, headers}: ApiRows) {
    const inputs = panels.current[index]?.querySelectorAll('input') ?? [];
    const invalid = [...inputs].find((field) => !field.checkValidity());
    if (invalid) return invalid;
    if (index === 1) secretHeaders(form, headers);
    if (index === 2) readParameters(form, String(form.get('url') ?? '').trim(), method, parameters);
  }

  /** Moves on only when this step is complete. Every step stays mounted, so nothing typed is lost. */
  function next(form: FormData) {
    try {
      const invalid = invalidField(step, form, connection.current);
      if (invalid) {
        invalid.reportValidity();
        return;
      }
    } catch (caught) {
      setError(errorMessage(caught));
      return;
    }
    if (step < CONNECTOR_STEPS.length - 1) setStep(step + 1);
    else void connect(form);
  }

  /** Switches views. JSON that cannot be read stays open with its problem. */
  function show(next: boolean) {
    if (busy || next === json) return;
    if (next) connection.write();
    else if (!connection.apply()) return;
    setError('');
    setJson(next);
  }

  /** Continue in JSON mode opens the first step that still needs something, such as a secret. */
  function continueFromJson(form: HTMLFormElement) {
    if (!connection.text.trim()) {
      connection.setProblem('Paste the JSON first, or switch to Form.');
      return;
    }
    const current = flushSync(() => connection.apply());
    if (!current) return;
    const data = new FormData(form);
    const open = CONNECTOR_STEPS.findIndex((_, index) => {
      try {
        return !!invalidField(index, data, current);
      } catch {
        return true;
      }
    });
    const target = open < 0 ? CONNECTOR_STEPS.length - 1 : open;
    flushSync(() => {
      setError('');
      setJson(false);
      setStep(target);
    });
    panels.current[target]?.querySelector<HTMLElement>('input:invalid:not([aria-hidden])')?.focus();
  }

  async function connect(form: FormData) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const input = connectionInput(kind, form, connection.current);
      const result = await addConnector(org, input);
      void navigate(connectorPath(result.connector), {state: {preview: result.preview}});
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <form ref={connection.form} id={id} noValidate
      onChange={() => setError('')}
      onSubmit={event => {
        event.preventDefault();
        if (json) continueFromJson(event.currentTarget);
        else next(new FormData(event.currentTarget));
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div>
          <Segmented size="sm" aria-label="Edit as" value={json ? 'json' : 'form'} options={[{value: 'form', label: 'Form'}, {value: 'json', label: 'JSON'}]}
            onValueChange={(value) => show(value === 'json')} />
        </div>
        {json && <ConnectionJsonField value={connection.text} error={connection.problem} onChange={connection.edit} />}
        <div hidden={json} className="space-y-4">
          <StepProgress key={step} steps={CONNECTOR_STEPS.map(({name}) => name)} current={step} />
          <div className="flex items-center gap-1 border-t border-border pt-3">
            <h3 className="text-sm font-medium">{CONNECTOR_STEPS[step]!.title}</h3>
            <InfoTip label={CONNECTOR_STEPS[step]!.title}>{CONNECTOR_STEPS[step]!.help}</InfoTip>
          </div>

          <div ref={(node) => { panels.current[0] = node; }} hidden={step !== 0} className="space-y-4">
            <Field label="Connection name" info="A short name for this tool, such as Order status. It appears in your Tools table.">
              {(props) => <Input {...props} autoFocus name="name" required maxLength={48} pattern="[a-zA-Z0-9][a-zA-Z0-9 ._\(\)\-]*" title="Start with a letter or number. Use letters, numbers, spaces, dots, underscores, parentheses or hyphens." placeholder="Order status" />}
            </Field>
            <Field label="When to use this tool" optional info="One sentence for the assistant, such as Look up an order by its number. If left blank, the assistant uses the connection name.">
              {(props) => <Input {...props} name="description" minLength={3} maxLength={400} placeholder="Look up an order by its number" />}
            </Field>
          </div>

          <div ref={(node) => { panels.current[1] = node; }} hidden={step !== 1} className="space-y-4">
            <Field label="Method" info="GET reads data. POST, PUT, PATCH and DELETE change it. Use the one the service’s documentation shows.">{(props) => <Select {...props} value={method}
              options={METHODS.map((value) => ({value, label: value}))} onValueChange={(value) => {
                const next = METHODS.find((m) => m === value);
                if (!next) return;
                setMethod(next);
                setRows(rowsFor(rows, method, next));
              }} />}</Field>
            <Field label="Endpoint URL" info="The full public HTTPS address, without a ?query. Write {number} as a whole part of the path to fill it from a parameter.">
              {props => <Input {...props} value={url} onChange={(event) => setUrl(event.target.value)} name="url" type="url" required maxLength={1000} placeholder="https://example.org/orders/{number}" />}
            </Field>
            <HeaderRows ids={headers} onChange={setHeaders} />
          </div>

          <div ref={(node) => { panels.current[2] = node; }} hidden={step !== 2}>
            <ParameterRows method={method} url={url} rows={rows} names={names} samples onRows={setRows} onNames={setNames} />
          </div>

          <div ref={(node) => { panels.current[3] = node; }} hidden={step !== 3} className="space-y-4">
          <ResponseFields key={fields.key} initial={fields.initial} onEdit={() => setError('')} />
          <label className="flex items-start gap-2 text-xs">
            <Checkbox name="shared" required className="mt-0.5" />
            I verified that the upstream account is restricted to the intended operations and data.
          </label>
          {method !== 'GET' && <Alert tone="warning">This operation changes data. It is not sent while connecting, and stays off until you switch it on.</Alert>}
          </div>
        </div>
        {error && !json && <Alert tone="danger">{error}</Alert>}
        {busy && <p role="status" className="text-xs">{method === 'GET' ? 'Testing the connection…' : 'Saving the connection…'}</p>}
      </fieldset>
    </form>
  );
}
