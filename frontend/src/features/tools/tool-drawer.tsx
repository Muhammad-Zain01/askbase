import {SupabaseSetup} from './supabase-setup';
import {Database, Globe, Plug, Plus, Server} from 'lucide-react';
import {useId, useState, type ReactElement} from 'react';
import {useNavigate} from 'react-router';
import type {Connector, Method} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Sheet, SheetClose, SheetContent, SheetTrigger} from '@/ui/sheet';
import {SheetChoice} from '@/ui/sheet-choice';
import {ConnectorForm} from './connector-form';
import {connectorPath, WEB_SEARCH_PATH} from './tool-path';

type Kind = Connector['kind'];

const kinds = (available?: boolean): Kind[] => available ? ['mcp', 'api', 'supabase'] : ['mcp', 'api'];
const REMOTE = {
  supabase: {icon: Database, label: 'Supabase', description: 'Reuse a connection or connect a project to work with approved tables, views and functions.'},
  mcp: {icon: Server, label: 'MCP server', description: 'Discover read-only tools from a trusted remote server.'},
  api: {icon: Plug, label: 'Custom API', description: 'Call one HTTPS endpoint to read or change data.'},
};

export function ConnectorChoices({available, projects}: {available?: boolean; projects: Connector[]}) {
  return (
    <div className="@container px-(--pad) py-4">
      <h4 className="mb-3 text-sm font-medium">Add a connection</h4>
      <div className="grid gap-3 @2xl:grid-cols-2">
        {kinds(available).map(kind => {
          const {icon: Icon, description} = REMOTE[kind];
          const label = kind === 'api' ? 'Connect custom API' : 'Connect ' + REMOTE[kind].label;
          return (
            <ToolDrawer key={kind} initialKind={kind} projects={projects}>
              <SheetChoice icon={<Icon />} label={label} aria-label={label} description={description} />
            </ToolDrawer>
          );
        })}
      </div>
    </div>
  );
}

export function ToolChoices({added, previous, available, onSelect}: {available?: boolean; added: boolean; previous?: Kind; onSelect: (kind: Kind | 'web') => void}) {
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
      {kinds(available).map(kind => {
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
export function ToolDrawer({children, added = false, initialKind, available, projects}: {available?: boolean; projects?: Connector[]; children: ReactElement; added?: boolean; initialKind?: Kind}) {
  const navigate = useNavigate();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState(initialKind);
  const [previous, setPrevious] = useState<Kind>();
  const [method, setMethod] = useState<Method>('GET');
  const [busy, setBusy] = useState(false);

  const [connecting, setConnecting] = useState(false);
  const connections = projects?.filter(p => p.kind === 'supabase') ?? [];
  const canReuse = kind === 'supabase' && connections.length > 0;
  const picking = canReuse && !connecting;

  function changeOpen(next: boolean) {
    if (busy) return;
    setOpen(next);
    setConnecting(false);
    setKind(initialKind);
    setPrevious(undefined);
    setMethod('GET');
  }

  function choose(choice: Kind | 'web') {
    if (choice === 'web') {
      changeOpen(false);
      void navigate(WEB_SEARCH_PATH);
    } else {
      setPrevious(choice);
      setKind(choice);
    }
  }

  return (
    <Sheet open={open} onOpenChange={changeOpen}>
      <SheetTrigger asChild>{children}</SheetTrigger>
      <SheetContent
        title={picking ? 'Use an existing connection' : kind ? `Connect ${REMOTE[kind].label}` : 'Add tool'}
        description={picking ? 'Choose a Supabase project to create a tool with its approved access. No new secret is needed.' : !kind ? 'Choose a tool to set up for your assistant.' : kind === 'supabase' ? 'Connect once, then create multiple tools with the same approved access.' : kind === 'mcp'
          ? 'Discover compatible read-only tools over Streamable HTTP.'
          : 'Describe one HTTPS request. The assistant fills only the typed parameters, and sees only the fields you select.'}
        closeDisabled={busy}
        footer={
          <>
            {canReuse && connecting ? (
              <Button variant="outline" disabled={busy} onClick={() => setConnecting(false)}>Back</Button>
            ) : kind && !initialKind ? (
              <Button variant="outline" disabled={busy} onClick={() => { setKind(undefined); setMethod('GET'); }}>Back</Button>
            ) : (
              <SheetClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></SheetClose>
            )}
            {kind && !picking && (
              <Button type="submit" form={formId} loading={busy}>
                {kind === 'mcp' ? 'Discover and save' : method === 'GET' ? 'Test and save' : 'Save'}
              </Button>
            )}
          </>
        }
      >
        {picking ? (
          <div className="space-y-4">
            <ul className="space-y-2">
              {connections.map((project, index) => (
                <li key={project.id}>
                  <SheetChoice icon={<Database />} autoFocus={index === 0}
                    label={<span className="break-all">{project.name}</span>}
                    description={project.suspended ? 'Suspended · Manage connection' :
                      `${project.tools.length} ${project.tools.length === 1 ? 'tool' : 'tools'} · ${project.offline ? 'Last refresh failed' : 'Create a tool'}`}
                    onSelect={() => void navigate(connectorPath(project) + (project.suspended ? '' : '?create=1'))} />
                </li>
              ))}
            </ul>
            <Button variant="outline" className="w-full" onClick={() => setConnecting(true)}>
              <Plus aria-hidden /> Connect another project
            </Button>
          </div>
        ) : kind === 'supabase' ? (
          <SupabaseSetup id={formId} createAfterSave={!initialKind} busy={busy} setBusy={setBusy} />
        ) : kind ? (
          <ConnectorForm id={formId} kind={kind} method={method} setMethod={setMethod} busy={busy} setBusy={setBusy} />
        ) : (
          <div className="space-y-4">
            <ToolChoices available={available} added={added} previous={previous} onSelect={choose} />
            <p className="text-xs text-muted">Python tools registered in the backend appear directly in the Tools table.</p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
