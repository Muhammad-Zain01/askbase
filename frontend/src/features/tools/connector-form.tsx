import {useEffect, useRef, useState} from 'react';
import {useNavigate} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {addConnector, METHODS, type Connector, type Method} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Checkbox} from '@/ui/checkbox';
import {InfoTip} from '@/ui/info-tip';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {StepProgress} from '@/ui/step-progress';
import {connectionInput, readParameters, rowsFor, secretHeaders, type Parameter} from './connection-input';
import {HeaderRows, ParameterRows} from './request-fields';
import {ResponseFields} from './response-fields';
import {CONNECTOR_STEPS} from './connector-steps';
import {connectorPath} from './tool-path';


/**
 * Connects a Custom API in steps: the details, a test of the service, and the preview of what it returns. On
 * success the new connection's own page opens, with the preview, where its operations are reviewed and switched on.
 */
export function ConnectorForm({id, kind, step, setStep, method, setMethod, busy, setBusy}: {
  id: string;
  kind: Connector['kind'];
  step: number;
  setStep: (step: number) => void;
  method: Method;
  setMethod: (method: Method) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const org = useOrgId();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Parameter[]>([]);
  const [headers, setHeaders] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [url, setUrl] = useState('');
  const [names, setNames] = useState<Record<number, string>>({});

  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const shown = useRef(step);

  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    setError('');
    panels.current[step]?.querySelector<HTMLElement>('input, button[role="combobox"]')?.focus();
  }, [step]);

  /** Moves on only when this step is complete. Every step stays mounted, so nothing typed is lost. */
  function next(form: FormData) {
    const fields = panels.current[step]?.querySelectorAll('input') ?? [];
    const invalid = [...fields].find((field) => !field.checkValidity());
    if (invalid) {
      invalid.reportValidity();
      return;
    }
    try {
      if (step === 1) secretHeaders(form, headers);
      if (step === 2) readParameters(form, url.trim(), method, rows);
    } catch (caught) {
      setError(errorMessage(caught));
      return;
    }
    if (step < CONNECTOR_STEPS.length - 1) setStep(step + 1);
    else void connect(form);
  }

  async function connect(form: FormData) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const input = connectionInput(kind, form, {method, parameters: rows, headers});
      const result = await addConnector(org, input);
      void navigate(connectorPath(result.connector), {state: {preview: result.preview}});
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <form id={id} noValidate
      onChange={() => setError('')}
      onSubmit={event => { event.preventDefault(); next(new FormData(event.currentTarget)); }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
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
            {props => <Input {...props} onChange={(event) => setUrl(event.target.value)} name="url" type="url" required maxLength={1000} placeholder="https://example.org/orders/{number}" />}
          </Field>
          <HeaderRows ids={headers} onChange={setHeaders} />
        </div>

        <div ref={(node) => { panels.current[2] = node; }} hidden={step !== 2}>
          <ParameterRows method={method} url={url} rows={rows} names={names} samples onRows={setRows} onNames={setNames} />
        </div>

        <div ref={(node) => { panels.current[3] = node; }} hidden={step !== 3} className="space-y-4">
        <ResponseFields onEdit={() => setError('')} />
        <label className="flex items-start gap-2 text-xs">
          <Checkbox name="shared" required className="mt-0.5" />
          I verified that the upstream account is restricted to the intended operations and data.
        </label>
        {method !== 'GET' && <Alert tone="warning">This operation changes data. It is not sent while connecting, and stays off until you switch it on.</Alert>}
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        {busy && <p role="status" className="text-xs">{method === 'GET' ? 'Testing the connection…' : 'Saving the connection…'}</p>}
      </fieldset>
    </form>
  );
}
