import {MoreHorizontal, Power, PowerOff} from 'lucide-react';
import {useState} from 'react';
import {Navigate, useParams, useSearchParams} from 'react-router';
import {appConnector, APPS, appStatus, type App} from '@/features/integrations/apps';
import {ConnectDrawer} from '@/features/integrations/connect-drawer';
import {useOrgId} from '@/features/organizations/organization-context';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {WebTest} from '@/features/tools/built-in-tests';
import {ConnectorTest} from '@/features/tools/connector-test';
import {ModelInstructions} from '@/features/tools/model-instructions';
import {OwnAppTools} from '@/features/tools/own-app-tools';
import {ToolNotFound, ToolPage} from '@/features/tools/tool-page';
import {appPath} from '@/features/tools/tool-path';
import {ToolSearch} from '@/features/tools/tool-search';
import {useAssign} from '@/features/tools/use-assign';
import {useToolAction} from '@/features/tools/use-tool-action';
import {WebAppTools} from '@/features/tools/web-app-tools';
import {appTools, connectionStatus, servedTools, usualTools} from '@/features/tools/web-tools';
import {switchTool, updateTools, type Connector, type Integration, type ToolCatalog} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Select} from '@/ui/select';
import {PageHeader} from '../shell/page-header';

const SECTIONS = [{value: 'tools', label: 'Tools'}, {value: 'test', label: 'Test'}, {value: 'instructions', label: 'Model instructions'}];

/** `/tools/apps/:app`: one integrated app with its tools, limits, a test and the guidance for the model. */
export function AppPage() {
  const {app: id} = useParams();
  const app = APPS.find((item) => item.id === id);
  return (
    <ToolPage>
      {(catalog, reload) => {
        if (!app) return <ToolNotFound />;
        const header = <PageHeader title={app.name} description={app.description}
          actions={<ConnectDrawer app={app} catalog={catalog} reload={reload}><Button variant="outline">{appStatus(catalog, app) ? 'Manage connection' : 'Connect'}</Button></ConnectDrawer>} />;
        if (app.ownTools) return <>{header}<OwnApp app={app} item={appConnector(catalog, app)} reload={reload} /></>;
        const item = catalog.integrations.find((integration) => integration.id === app.id);
        if (!item) return <ToolNotFound />;
        return (
          <>
            {header}
            <SettingsTabs id="app" label="Tool sections" items={SECTIONS}>
              {(section) => (
                <>
                  <div hidden={section !== 'tools'}><WebTools catalog={catalog} item={item} reload={reload} /></div>
                  <div hidden={section !== 'test'}><WebTest catalog={catalog} item={item} /></div>
                  <div hidden={section !== 'instructions'}>
                    <Card>
                      <CardHeader title="Model instructions" description="Guidance for each web tool. It applies whichever app serves the tool." />
                      <div className="divide-y divide-border px-(--pad)">
                        {appTools(item).map(({id: key, name, detail}) => (
                          <div key={key} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                            <span>{name}</span>
                            <ModelInstructions name={'web.' + key} label={name} saved={catalog.instructions?.['web.' + key]}
                              description={catalog.descriptions?.['web.' + key] ?? detail} reload={reload} />
                          </div>
                        ))}
                      </div>
                    </Card>
                  </div>
                </>
              )}
            </SettingsTabs>
          </>
        );
      }}
    </ToolPage>
  );
}

/** An app that brings its own tools: its switches, a test, and the guidance for the model. */
function OwnApp({app, item, reload}: {app: App; item?: Connector; reload: () => void}) {
  const org = useOrgId();
  const [query, setQuery] = useState('');
  const {busy, error, run} = useToolAction(reload);
  if (!item) return <Alert>Connect {app.name} to use its tools.</Alert>;
  const draftOnly = item.tools.every(({audience}) => audience === 'draft');
  return (
    <SettingsTabs id="app" label="Tool sections" items={draftOnly ? SECTIONS.filter(({value}) => value !== 'test') : SECTIONS}>
      {(section) => (
        <>
          <div hidden={section !== 'tools'}>
            <Card>
              <CardHeader title="Tools" info={`Changes apply to the next Draft chat message.${draftOnly ? '' : ' A published version keeps the tools it was made with.'}`}
                actions={<Badge dot tone="success">Connected</Badge>}>
                {item.tools.length > 1 && <CardSearch app={app.name} value={query} onChange={setQuery} />}
              </CardHeader>
              {error && <Alert tone="danger" title="Changes were not saved" className="m-(--pad)">{error}</Alert>}
              {!!item.new_tools && <Alert className="m-(--pad)">New tools are available. Open Manage connection and test it to list them, switched off.</Alert>}
              <OwnAppTools item={item} query={query} busy={busy}
                onToggle={(name, enabled) => void run(() => switchTool(org, name, enabled, item))} />
              {!draftOnly && (
                <CardFooter>
                  <p className="text-xs text-muted">Signed-in members can use these tools. Visitors get Create a person only, on a channel whose version includes it. A change needs every value written in the message and exactly one matching record. A delete waits for a press of Delete in the chat.</p>
                </CardFooter>
              )}
            </Card>
          </div>
          {!draftOnly && <div hidden={section !== 'test'}><ConnectorTest key={item.revision} item={item} /></div>}
          <div hidden={section !== 'instructions'}>
            <Card>
              <CardHeader title="Model instructions" description="Guidance for each tool, sent to the model with its description." />
              <div className="divide-y divide-border px-(--pad)">
                {item.tools.map((tool) => (
                  <div key={tool.name} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                    <span>{tool.label}</span>
                    <ModelInstructions connector={item} name={tool.name} label={tool.label ?? tool.name} saved={tool.instructions} description={tool.description} reload={reload} />
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </SettingsTabs>
  );
}

/** The search box of an app's Tools card. It takes its own line on a narrow screen. */
function CardSearch({app, value, onChange}: {app: string; value: string; onChange: (value: string) => void}) {
  return (
    <div className="max-sm:order-last max-sm:w-full sm:ml-auto sm:w-56">
      <ToolSearch label={`Search ${app} tools`} value={value} onChange={onChange} />
    </div>
  );
}

function WebTools({catalog, item, reload}: {catalog: ToolCatalog; item: Integration; reload: () => void}) {
  const org = useOrgId();
  const [query, setQuery] = useState('');
  const action = useToolAction(reload);
  const {asking, onAssign, dialog} = useAssign(action);
  const {busy, error, run} = action;
  const on = servedTools(catalog, item);
  const usual = item.verified ? usualTools(catalog, item) : [];
  return (
    <Card>
      <CardHeader title="Tools" info="Changes apply to the next Draft chat message. A published version keeps the tools it was made with."
        actions={<>
          <Badge dot tone={item.verified ? 'success' : item.connected ? 'warning' : 'neutral'}>{connectionStatus(item)}</Badge>
          {(usual.length > 0 || on.length > 0) && (
            <Menu>
              <MenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={'Actions for ' + item.name}><MoreHorizontal aria-hidden /></Button>
              </MenuTrigger>
              <MenuContent align="end">
                {usual.length > 0 && <MenuItem onSelect={() => onAssign(usual, item.id)}><Power aria-hidden /> Turn on the usual tools</MenuItem>}
                {on.length > 0 && <MenuItem onSelect={() => onAssign(on, null)}><PowerOff aria-hidden /> Turn off all its tools</MenuItem>}
              </MenuContent>
            </Menu>
          )}
        </>}>
        <CardSearch app={item.name} value={query} onChange={setQuery} />
      </CardHeader>
      {!item.verified && <Alert className="m-(--pad)">{item.connected ? 'Test the connection before turning on its tools.' : `Connect ${item.name} to use its tools.`}</Alert>}
      {error && !asking && <Alert tone="danger" title="Changes were not saved" className="m-(--pad)">{error}</Alert>}
      <WebAppTools catalog={catalog} item={item} query={query} busy={busy}
        onAssign={(tool, provider) => onAssign([tool], provider)}
        onLimits={(limits) => void run(() => updateTools(org, {limits, provider: item.id}))} />
      <CardFooter className="flex-wrap justify-between gap-y-2">
        <p className="min-w-0 flex-1 basis-60 text-xs text-muted">{item.name} receives search terms or addresses and may charge per request. The limit counts every web app, with up to one crawl or research request.</p>
        <label htmlFor="web-limit" className="text-xs font-medium">Web calls per turn</label>
        <Select id="web-limit" className="w-28" disabled={busy} value={String(catalog.web_call_limit)}
          options={Array.from({length: item.max_calls}, (_, i) => i + 1).map((n) => ({value: String(n), label: n === 1 ? '1 call' : n + ' calls'}))}
          onValueChange={(value) => void run(() => updateTools(org, {web_call_limit: Number(value)}))} />
      </CardFooter>
      {dialog}
    </Card>
  );
}

/** Old links to the single Web search tool open the app they named, or the list. */
export function WebSearchRedirect() {
  const provider = useSearchParams()[0].get('integration');
  return <Navigate replace to={provider ? appPath(provider) : '/tools'} />;
}
