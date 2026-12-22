import {Globe, Plug} from 'lucide-react';
import {useId, useState, type ReactElement} from 'react';
import {useNavigate} from 'react-router';
import type {Connector, Method} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Sheet, SheetClose, SheetContent, SheetTrigger} from '@/ui/sheet';
import {SheetChoice} from '@/ui/sheet-choice';
import {ConnectorForm} from './connector-form';
import {CONNECTOR_STEPS} from './connector-steps';
import {WEB_SEARCH_PATH} from './tool-path';

type Kind = Connector['kind'];

const KINDS: Kind[] = ['api'];
const REMOTE = {
  api: {icon: Plug, label: 'Custom API', description: 'Call one HTTPS endpoint to read or change data.'},
};

export function ConnectorChoices() {
  return (
    <div className="@container px-(--pad) py-4">
      <h4 className="mb-3 text-sm font-medium">Add a connection</h4>
      <div className="grid gap-3 @2xl:grid-cols-2">
        {KINDS.map(kind => {
          const {icon: Icon, description} = REMOTE[kind];
          const label = 'Connect custom API';
          return (
            <ToolDrawer key={kind} initialKind={kind}>
              <SheetChoice icon={<Icon />} label={label} aria-label={label} description={description} />
            </ToolDrawer>
          );
        })}
      </div>
    </div>
  );
}

export function ToolChoices({added, previous, onSelect}: {added: boolean; previous?: Kind; onSelect: (kind: Kind | 'web') => void}) {
  return (
    <ul className="space-y-2">
      <li>
        <SheetChoice
          icon={<Globe />}
          label={<>Web search {added && <Badge tone="success" dot>Added</Badge>}</>}
          description="Search the web, read pages and research topics with Context.dev or Firecrawl."
          autoFocus={!previous}
          onSelect={() => onSelect('web')}
        />
      </li>
      {KINDS.map(kind => {
        const {icon: Icon, label, description} = REMOTE[kind];
        return (
          <li key={kind}>
            <SheetChoice icon={<Icon />} label={label} description={description} autoFocus={kind === previous} onSelect={() => onSelect(kind)} />
          </li>
        );
      })}
    </ul>
  );
}

/** Tools starts at the picker. Settings opens the same drawer directly on a connector. */
export function ToolDrawer({children, added = false, initialKind}: {children: ReactElement; added?: boolean; initialKind?: Kind}) {
  const navigate = useNavigate();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(initialKind);
  const [previous, setPrevious] = useState<Kind>();
  const [method, setMethod] = useState<Method>('GET');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [json, setJson] = useState(false);

  function changeOpen(next: boolean) {
    if (busy) return;
    setOpen(next);
    setKind(initialKind);
    setPrevious(undefined);
    setMethod('GET');
    setStep(0);
    setJson(false);
  }

  function choose(choice: Kind | 'web') {
    if (choice === 'web') {
      changeOpen(false);
      void navigate(WEB_SEARCH_PATH);
    } else {
      setPrevious(choice);
      setKind(choice);
      setStep(0);
    }
  }

  return (
    <Sheet open={open} onOpenChange={changeOpen}>
      <SheetTrigger asChild>{children}</SheetTrigger>
      <SheetContent
          title={kind ? `Connect ${REMOTE[kind].label}` : 'Add tool'}
          description={!kind ? 'Choose a tool to set up for your assistant.' : 'Describe one HTTPS request. The assistant fills only the typed parameters, and sees only the fields you select.'}
          closeDisabled={busy}
          footer={
            <>
              {kind && json ? (
                <Button variant="outline" onClick={() => setJson(false)}>Discard JSON</Button>
              ) : kind && step > 0 ? (
                <Button variant="outline" disabled={busy} onClick={() => setStep(step - 1)}>Back</Button>
              ) : kind && !initialKind ? (
                <Button variant="outline" disabled={busy} onClick={() => { setKind(undefined); setMethod('GET'); }}>Back</Button>
              ) : (
                <SheetClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></SheetClose>
              )}
              {kind && (
                <Button type="submit" form={formId} loading={busy}>
                  {json || step < CONNECTOR_STEPS.length - 1 ? 'Continue' : method === 'GET' ? 'Test and save' : 'Save'}
                </Button>
              )}
            </>
          }
        >
          {kind ? (
            <ConnectorForm id={formId} kind={kind} step={step} setStep={setStep} json={json} setJson={setJson} method={method} setMethod={setMethod} busy={busy} setBusy={setBusy} />
          ) : (
            <div className="space-y-4">
              <ToolChoices added={added} previous={previous} onSelect={choose} />
              <p className="text-xs text-muted">Python tools registered in the backend appear directly in the Tools table.</p>
            </div>
          )}
        </SheetContent>
    </Sheet>
  );
}
