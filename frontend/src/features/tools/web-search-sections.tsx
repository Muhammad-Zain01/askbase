import {useState, type ReactNode} from 'react';
import {Link} from 'react-router';
import {WebSetup} from './web-setup';
import {ConnectionEditor} from '@/features/settings/connection-editor';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {updateTools, type Integration, type ToolCatalog, type WebLimits, type WebTool} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {InfoTip} from '@/ui/info-tip';
import {Select} from '@/ui/select';
import {Switch} from '@/ui/switch';
import {toast} from '@/ui/toast';
import {OperationLimits} from './operation-limits';
import {activeCapabilities, capabilities, connectionStatus, newsUnavailable, providerDraft, webAssignments, type Draft} from './web-tools';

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
        </div>
        <Select id="web-integration" disabled={busy} placeholder="Choose an integration" value={provider?.id ?? ''}
          options={providers.map((item) => ({value: item.id, label: item.name, detail: connectionStatus(item)}))} onValueChange={select} />
        {(!provider || connection) && <WebSetup selected={provider?.id} />}
        {provider && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge dot tone={provider.verified ? 'success' : 'neutral'}>{connectionStatus(provider)}</Badge>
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
              <div className="flex items-center gap-1">
                <h3 className="text-sm font-medium">Capabilities</h3>
                <InfoTip label="Capabilities">Set the maximum per request for each enabled capability.</InfoTip>
              </div>
              <span className="text-xs tabular-nums text-muted">{enabled.length} of {capabilities.length} selected</span>
            </div>
            <div className="divide-y divide-border">
              {capabilities.map(({id, name, detail, icon: Icon}) => {
                const blocked = id === 'search_news' && newsUnavailable(provider);
                const checked = enabled.includes(id);
                return (
                  <div key={id} className="py-2.5">
                    <div className="flex items-center gap-3">
                      <Icon aria-hidden className="size-4 shrink-0 text-muted" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <label htmlFor={id} className="text-sm font-medium">{name}</label>
                          <InfoTip label={name}>{detail}</InfoTip>
                        </div>
                        {blocked && <p id={id + '-detail'} className="text-xs text-muted">Context.dev news supports up to three allowed websites. Edit the list or use General search.</p>}
                      </div>
                      <Switch id={id} aria-describedby={blocked ? id + '-detail' : undefined} disabled={busy || blocked}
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
            <div className="flex min-w-36 flex-1 items-center gap-1">
              <label htmlFor="web-limit" className="text-sm font-medium">Web calls per turn</label>
              <InfoTip label="Web calls per turn">Up to one crawl or research request per turn.</InfoTip>
            </div>
            <Select id="web-limit" className="w-28" disabled={busy} value={String(limit)}
              options={Array.from({length: provider.max_calls}, (_, i) => i + 1).map((n) => ({value: String(n), label: n === 1 ? '1 call' : n + ' calls'}))}
              onValueChange={(value) => setLimit(Number(value))} />
          </div>
          <Alert>{provider.name} receives search terms or URLs and may charge per request. Crawling and research can use several credits.</Alert>
        </>
      )}
      <Link className="text-link text-xs" to="/settings#integrations">Other integrations</Link>
    </div>
  );
}

/**
 * The web search page's one section: choose an integration, connect and test it, pick the capabilities with their
 * limits, and save them together. Saving assigns every selected capability to the one integration.
 */
export function WebSearchEditor({catalog, initialProvider, reload}: {catalog: ToolCatalog; initialProvider?: string; reload: () => void}) {
  const org = useOrgId();
  const providers = catalog.integrations;
  const added = activeCapabilities(catalog).length > 0;
  const assigned = [...new Set(activeCapabilities(catalog).map(({id}) => catalog[id]))];
  const verified = providers.filter((item) => item.verified);
  const [selected, select] = useState(initialProvider || (assigned.length === 1 ? assigned[0] : verified.length === 1 ? verified[0]?.id : ''));
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(providers.map((item) => [item.id, providerDraft(catalog, item)])));
  const [limit, setLimit] = useState(catalog.web_call_limit);
  const provider = providers.find((item) => item.id === selected);
  const [editing, setEditing] = useState(!!provider && !provider.verified);
  const [connecting, setConnecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const busy = saving || connecting;
  const draft = provider && drafts[provider.id];
  const enabled = draft?.switches.filter((id) => id !== 'search_news' || !provider || !newsUnavailable(provider)) ?? [];
  const assignments = webAssignments(provider?.id ?? '', enabled);
  const edited = limit !== catalog.web_call_limit || capabilities.some(({id}) => assignments[id] !== catalog[id])
    || (provider && draft && (Object.keys(draft.limits) as (keyof WebLimits)[]).some((key) => draft.limits[key] !== provider.limits[key]));
  const connection = provider && (editing || !provider.verified) && (
    <div className="space-y-3 border-y border-border py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{provider.connected ? 'Connection settings' : 'Connect ' + provider.name}</h3>
        {provider.verified && <Button variant="ghost" size="xs" disabled={busy} onClick={() => setEditing(false)}>Cancel edits</Button>}
      </div>
      <ConnectionEditor key={provider.id} item={provider} reload={reload} close={() => setEditing(false)} onBusy={setConnecting} />
    </div>
  );

  function change(patch: Partial<Draft>) {
    if (draft && provider) setDrafts({...drafts, [provider.id]: {...draft, ...patch}});
  }

  async function save() {
    if (busy) return;
    setSaving(true);
    setError('');
    try {
      await updateTools(org, {...assignments, limits: draft?.limits, web_call_limit: limit});
      reload();
      toast.success('Web search saved');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <section aria-label="Web search">
        <CardHeader title={added ? 'Configure web search' : 'Add web search'}
          info="Choose one integration for all enabled capabilities. Changes apply to the next Draft chat message." />
        <div className="space-y-4 p-(--pad)">
          {assigned.length > 1 && (
            <Alert>Your capabilities currently use multiple integrations. Saving moves all selected capabilities to one integration.</Alert>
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
          {error && <Alert tone="danger" title="Changes were not saved">{error}</Alert>}
        </div>
        <CardFooter className="justify-end">
          <Button disabled={!provider?.verified || !!connection || !enabled.length || !edited} loading={saving} onClick={() => void save()}>
            {added ? 'Save changes' : 'Add web search'}
          </Button>
        </CardFooter>
      </section>
    </Card>
  );
}
