import {ChevronRight, Globe, Plug, Server} from 'lucide-react';
import {useState, type ReactNode} from 'react';
import {Link} from 'react-router';
import type {Integration, Policy, ToolCatalog, WebLimits, WebTool} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {ConnectionEditor} from '@/features/settings/connection-editor';
import {ConnectorDrawer} from './connector-drawer';
import {OperationLimits} from './operation-limits';
import {Select} from '@/ui/select';
import {SheetClose, SheetContent} from '@/ui/sheet';
import {Switch} from '@/ui/switch';
import {activeCapabilities, capabilities, newsUnavailable, providerDraft, webAssignments, type Draft} from './web-tools';

export function ToolChoices({added, onSelect}: {added: boolean; onSelect: () => void}) {
  return (
    <button type="button" onClick={onSelect}
      className="focus-ring flex w-full items-center gap-3 rounded-lg border border-border p-4 text-left hover:bg-fg/4">
      <Globe aria-hidden className="size-5 shrink-0 text-muted" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
          Web search {added && <Badge tone="success" dot>Added</Badge>}
        </span>
        <span className="mt-1 block text-xs text-muted">
          Search the web, read pages and research topics with Context.dev or Firecrawl.
        </span>
      </span>
      <span className="text-xs font-medium">{added ? 'Configure' : 'Set up'}</span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </button>
  );
}

function status(provider: Integration) {
  return provider.verified ? 'Verified' : provider.connected ? 'Needs test' : 'Not connected';
}

export function WebSettings({providers, provider, select, enabled, toggle, limit, setLimit, busy, connection, edit, limits, setLimits}: {
  providers: Integration[];
  provider?: Integration;
  select: (id: string) => void;
  enabled: WebTool[];
  toggle: (id: WebTool) => void;
  limit: number;
  setLimit: (value: number) => void;
  busy: boolean;
  connection?: ReactNode;
  edit: () => void;
  limits?: WebLimits;
  setLimits: (value: WebLimits) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="web-integration" className="text-sm font-medium">Integration</label>
          <Link className="text-xs text-fg underline" to="/settings#integrations">Manage integrations</Link>
        </div>
        <Select id="web-integration" disabled={busy} placeholder="Choose an integration" value={provider?.id ?? ''}
          options={providers.map((item) => ({value: item.id, label: item.name, detail: status(item)}))} onValueChange={select} />
        {provider && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge dot tone={provider.verified ? 'success' : 'neutral'}>{status(provider)}</Badge>
            {!connection && (
              <Button size="xs" variant="outline" disabled={busy} onClick={edit}>Edit connection</Button>
            )}
          </div>
        )}
      </div>
      {provider && (connection || (
        <div className="border-t border-border pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium">Allowed websites</span>
            <Button size="xs" variant="ghost" disabled={busy} aria-label="Edit allowed websites" onClick={edit}>Edit</Button>
          </div>
          <p className="text-xs text-muted [overflow-wrap:anywhere]">
            {provider.restrict_websites ? provider.origins.join(', ') : 'Any public HTTPS website'}
          </p>
        </div>
      ))}
      {provider && limits && (
        <>
          <section aria-label="Capabilities">
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h3 className="text-sm font-medium">Capabilities</h3>
              <span className="text-xs tabular-nums text-muted">{enabled.length} of {capabilities.length} selected</span>
            </div>
            <p className="pt-2 text-xs text-muted">Set the maximum per request for each enabled capability.</p>
            <div className="divide-y divide-border">
              {capabilities.map(({id, name, detail, icon: Icon}) => {
                const blocked = id === 'search_news' && newsUnavailable(provider);
                const checked = enabled.includes(id);
                return (
                  <div key={id} className="py-2.5">
                    <div className="flex items-center gap-3">
                      <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                      <div className="min-w-0 flex-1">
                        <label htmlFor={id} className="block text-sm font-medium">{name}</label>
                        <p id={id + '-detail'} className="text-xs text-muted">
                          {blocked ? 'Context.dev news supports up to three allowed websites. Edit the list or use General search.' : detail}
                        </p>
                      </div>
                      <Switch id={id} aria-describedby={id + '-detail'} disabled={busy || blocked}
                        checked={checked} onClick={() => toggle(id)} />
                    </div>
                    {checked && (
                      <OperationLimits maxima={provider.maxima} capability={id} provider={provider.id} limits={limits} change={setLimits} busy={busy} />
                    )}
                  </div>
                );
              })}
            </div>
            {!enabled.length && <p role="status" className="text-xs text-muted">Enable at least one capability or remove Web search from Tools.</p>}
          </section>
          <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
            <div className="min-w-36 flex-1">
              <label htmlFor="web-limit" className="text-sm font-medium">Web calls per turn</label>
              <p className="text-xs text-muted">Up to one crawl or research request per turn.</p>
            </div>
            <Select id="web-limit" className="w-28" disabled={busy} value={String(limit)}
              options={Array.from({length: provider.max_calls}, (_, i) => i + 1).map((n) => ({value: String(n), label: n === 1 ? '1 call' : n + ' calls'}))}
              onValueChange={(value) => setLimit(Number(value))} />
          </div>
          <Alert>{provider.name} receives search terms or URLs and may charge per request. Crawling and research can use several credits.</Alert>
        </>
      )}
    </div>
  );
}

export function AddToolDrawer({catalog, configuring, busy, error, onSave, reload, onBusy, initialProvider, close}: {
  close: () => void;
  catalog: ToolCatalog;
  configuring: boolean;
  busy: boolean;
  error: string;
  onSave: (changes: Partial<Policy>) => void;
  reload: () => void;
  onBusy: (value: boolean) => void;
  initialProvider?: string;
}) {
  const providers = catalog.integrations;
  const active = activeCapabilities(catalog);
  const added = active.length > 0;
  const assigned = [...new Set(active.map(({id}) => catalog[id]))];
  const verified = providers.filter((item) => item.verified);
  const [remote, setRemote] = useState<'mcp' | 'api'>();
  const [setup, setSetup] = useState(configuring);
  const [selected, select] = useState(initialProvider || (assigned.length === 1 ? assigned[0] : verified.length === 1 ? verified[0]?.id : ''));
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(providers.map((item) => [item.id, providerDraft(catalog, item)])));
  const [limit, setLimit] = useState(catalog.web_call_limit);
  const provider = providers.find((item) => item.id === selected);
  const [editing, setEditing] = useState(!!provider && !provider.verified);
  const draft = provider && drafts[provider.id];
  const enabled = draft?.switches.filter((id) => id !== 'search_news' || !provider || !newsUnavailable(provider)) ?? [];

  function change(patch: Partial<Draft>) {
    if (draft && provider) setDrafts({...drafts, [provider.id]: {...draft, ...patch}});
  }

  if (remote) return <ConnectorDrawer selection={remote} busy={busy} onBusy={onBusy} reload={reload} close={close} />;

  if (!setup) {
    return (
      <SheetContent title="Add tool" description="Choose a tool to set up for your assistant.">
        <div className="space-y-3">
          <ToolChoices added={added} onSelect={() => setSetup(true)} />
          {([
            ['mcp', Server, 'MCP server', 'Discover read-only tools from a trusted remote server.'],
            ['api', Plug, 'Custom API', 'Look up selected fields from an HTTPS GET endpoint.'],
          ] as const).map(([kind, Icon, title, detail]) => (
            <button key={kind} type="button" onClick={() => setRemote(kind)}
              className="focus-ring flex w-full items-center gap-3 rounded-lg border border-border p-4 text-left hover:bg-fg/4">
              <Icon aria-hidden className="size-5 shrink-0 text-muted" />
              <span className="min-w-0 flex-1">
                <span className="text-sm font-medium">{title}</span>
                <span className="mt-1 block text-xs text-muted">{detail}</span>
              </span>
              <span className="text-xs font-medium">Set up</span>
              <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
            </button>
          ))}
          <p className="text-xs text-muted">Python tools registered in the backend appear directly in the Tools table.</p>
        </div>
      </SheetContent>
    );
  }

  const assignments = webAssignments(provider?.id ?? '', enabled);
  const edited = limit !== catalog.web_call_limit || capabilities.some(({id}) => assignments[id] !== catalog[id])
    || (provider && draft && (Object.keys(draft.limits) as (keyof WebLimits)[]).some((key) => draft.limits[key] !== provider.limits[key]));
  const connection = provider && (editing || !provider.verified) && (
    <div className="space-y-3 border-y border-border py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{provider.connected ? 'Connection settings' : 'Connect ' + provider.name}</h3>
        {provider.verified && <Button variant="ghost" size="xs" disabled={busy} onClick={() => setEditing(false)}>Cancel edits</Button>}
      </div>
      <ConnectionEditor key={provider.id} item={provider} inline reload={reload} close={() => setEditing(false)} onBusy={onBusy} />
    </div>
  );
  return (
    <SheetContent title={added ? 'Configure web search' : 'Add web search'}
      description="Choose one integration for all enabled capabilities. Changes apply to the next Draft chat message."
      footer={
        <>
          {!configuring && <Button variant="ghost" className="mr-auto" disabled={busy} onClick={() => setSetup(false)}>Back</Button>}
          <SheetClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></SheetClose>
          <Button disabled={!provider?.verified || !!connection || !enabled.length || !edited} loading={busy && !connection}
            onClick={() => onSave({...assignments, limits: draft?.limits, web_call_limit: limit})}>
            {added ? 'Save changes' : 'Add web search'}
          </Button>
        </>
      }>
      {error && <Alert className="mb-4" tone="danger">{error}</Alert>}
      {assigned.length > 1 && (
        <Alert className="mb-4">Your capabilities currently use multiple integrations. Saving moves all selected capabilities to one integration.</Alert>
      )}
      <WebSettings providers={providers} provider={provider} busy={busy} connection={connection} edit={() => setEditing(true)}
        select={(id) => {
          select(id);
          setEditing(!providers.find((item) => item.id === id)?.verified);
        }}
        enabled={enabled} limit={limit} setLimit={setLimit} limits={draft?.limits} setLimits={(limits) => change({limits})}
        toggle={(id) => {
          if (draft) change({switches: draft.switches.includes(id) ? draft.switches.filter((key) => key !== id) : [...draft.switches, id]});
        }} />
    </SheetContent>
  );
}
