import {Plug} from 'lucide-react';
import {useId, useState, type ReactElement} from 'react';
import {useNavigate} from 'react-router';
import {AppLogo} from '@/features/integrations/app-logo';
import {byCategory, type App} from '@/features/integrations/apps';
import {ConnectionEditor} from '@/features/settings/connection-editor';
import type {Method, ToolCatalog} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Sheet, SheetClose, SheetContent, SheetTrigger} from '@/ui/sheet';
import {SheetChoice} from '@/ui/sheet-choice';
import {ConnectorForm} from './connector-form';
import {CONNECTOR_STEPS} from './connector-steps';
import {appPath} from './tool-path';
import {WebSetup} from './web-setup';
import {connectionStatus} from './web-tools';

type Choice = App | 'api';

/** Every app by category with its status, then the custom request. */
export function ToolChoices({catalog, previous, onSelect}: {catalog: ToolCatalog; previous?: Choice; onSelect: (choice: Choice) => void}) {
  return (
    <div className="space-y-5">
      {byCategory().map(([category, apps]) => (
        <section key={category} aria-label={category} className="space-y-2">
          <h3 className="text-xs font-medium text-muted">{category}</h3>
          <ul className="space-y-2">
            {apps.map((app) => {
              const item = catalog.integrations.find(({id}) => id === app.id);
              return item && (
                <li key={app.id}>
                  <SheetChoice logo={<AppLogo app={app} />} description={app.description} autoFocus={previous === app} onSelect={() => onSelect(app)}
                    label={<>{app.name} {item.connected && <Badge tone={item.verified ? 'success' : 'warning'} dot>{connectionStatus(item)}</Badge>}</>} />
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <section aria-label="Custom" className="space-y-2">
        <h3 className="text-xs font-medium text-muted">Custom</h3>
        <SheetChoice icon={<Plug />} label="Custom API" description="Call one HTTPS endpoint to read or change data." autoFocus={previous === 'api'} onSelect={() => onSelect('api')} />
      </section>
    </div>
  );
}

/** The picker, then the connection of the chosen app or the Custom API form in the same drawer. */
export function ToolDrawer({children, catalog, reload}: {children: ReactElement; catalog: ToolCatalog; reload: () => void}) {
  const navigate = useNavigate();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<Choice>();
  const [previous, setPrevious] = useState<Choice>();
  const [method, setMethod] = useState<Method>('GET');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [json, setJson] = useState(false);
  const api = choice === 'api';
  const app = choice && choice !== 'api' ? choice : undefined;
  const item = catalog.integrations.find(({id}) => id === app?.id);

  function changeOpen(next: boolean) {
    if (busy) return;
    setOpen(next);
    setChoice(undefined);
    setPrevious(undefined);
    setMethod('GET');
    setStep(0);
    setJson(false);
  }

  function choose(next: Choice) {
    if (next !== 'api' && catalog.integrations.find(({id}) => id === next.id)?.verified) {
      changeOpen(false);
      void navigate(appPath(next.id));
      return;
    }
    setPrevious(next);
    setChoice(next);
    setStep(0);
  }

  return (
    <Sheet open={open} onOpenChange={changeOpen}>
      <SheetTrigger asChild>{children}</SheetTrigger>
      <SheetContent
          title={api ? 'Connect Custom API' : app ? 'Connect ' + app.name : 'Add tool'}
          description={app ? 'The key is shared by your whole organization.' : !api ? 'Choose an app, or describe your own request.' : 'Describe one HTTPS request. The assistant fills only the typed parameters, and sees only the fields you select.'}
          closeDisabled={busy}
          footer={
            <>
              {api && json ? (
                <Button variant="outline" onClick={() => setJson(false)}>Discard JSON</Button>
              ) : api && step > 0 ? (
                <Button variant="outline" disabled={busy} onClick={() => setStep(step - 1)}>Back</Button>
              ) : choice ? (
                <Button variant="outline" disabled={busy} onClick={() => { setChoice(undefined); setMethod('GET'); }}>Back</Button>
              ) : (
                <SheetClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></SheetClose>
              )}
              {api && (
                <Button type="submit" form={formId} loading={busy}>
                  {json || step < CONNECTOR_STEPS.length - 1 ? 'Continue' : method === 'GET' ? 'Test and save' : 'Save'}
                </Button>
              )}
            </>
          }
        >
          {api ? (
            <ConnectorForm id={formId} kind="api" step={step} setStep={setStep} json={json} setJson={setJson} method={method} setMethod={setMethod} busy={busy} setBusy={setBusy} />
          ) : item ? (
            <div className="space-y-5">
              {!item.verified && <WebSetup selected={item.id} />}
              <ConnectionEditor key={item.id} item={item} reload={reload} close={() => changeOpen(false)} onBusy={setBusy} />
            </div>
          ) : (
            <div className="space-y-4">
              <ToolChoices catalog={catalog} previous={previous} onSelect={choose} />
              <p className="text-xs text-muted">Python tools registered in the backend appear directly in Tools.</p>
            </div>
          )}
        </SheetContent>
    </Sheet>
  );
}
