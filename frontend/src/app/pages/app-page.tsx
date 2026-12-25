import {MoreHorizontal, Power, PowerOff} from 'lucide-react';
import {useState, type ReactNode} from 'react';
import {Navigate, useParams, useSearchParams} from 'react-router';
import {AppLogo} from '@/features/integrations/app-logo';
import {appConnector, APPS, appStatus, type App} from '@/features/integrations/apps';
import {ConnectDrawer} from '@/features/integrations/connect-drawer';
import {useOrgId} from '@/features/organizations/organization-context';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {WebTest} from '@/features/tools/built-in-tests';
import {ConnectorTest} from '@/features/tools/connector-test';
import {InstructionList} from '@/features/tools/instruction-list';
import {OwnAppTools} from '@/features/tools/own-app-tools';
import {ToolNotFound, ToolPage} from '@/features/tools/tool-page';
import {appPath} from '@/features/tools/tool-path';
import {useAssign} from '@/features/tools/use-assign';
import {useToolAction} from '@/features/tools/use-tool-action';
import {WebAppTools} from '@/features/tools/web-app-tools';
import {appTools, servedTools, usualTools} from '@/features/tools/web-tools';
import {switchTool, updateTools, type Connector, type Integration, type ToolCatalog} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {SearchInput} from '@/ui/search-input';
import {Select} from '@/ui/select';
import {Tile, TileHeader} from '@/ui/tile';
import {PageHeader} from '../shell/page-header';

const SECTIONS = [{value: 'tools', label: 'Tools'}, {value: 'test', label: 'Test'}, {value: 'instructions', label: 'Instructions'}];
const APPLIES = 'Changes apply to the next Draft chat message. A published version keeps the tools it was made with.';

interface AppProps {
  app: App;
  catalog: ToolCatalog;
  reload: () => void;
}

/** `/tools/apps/:app`: one integrated app with its tools, limits, a test and the guidance for the model. */
export function AppPage() {
  const {app: id} = useParams();
  const app = APPS.find((item) => item.id === id);
  return (
    <ToolPage>
      {(catalog, reload) => {
        if (!app) return <ToolNotFound />;
        const props = {app, catalog, reload};
        if (app.ownTools) return <OwnApp {...props} item={appConnector(catalog, app)} />;
        const item = catalog.integrations.find((integration) => integration.id === app.id);
        return item ? <WebApp {...props} item={item} /> : <ToolNotFound />;
      }}
    </ToolPage>
  );
}

/** The app's mark and name, how many of its tools are on, and its connection. */
function AppHeader({app, catalog, reload, on, total, info = APPLIES, actions}: AppProps & {on: number; total: number; info?: ReactNode; actions?: ReactNode}) {
  const connected = appStatus(catalog, app);
  return (
    <PageHeader icon={<AppLogo app={app} large />} title={app.name} info={info}
      description={connected ? `${on} of ${total} ${total === 1 ? 'tool' : 'tools'} on` : app.description}
      actions={<>
        <ConnectDrawer app={app} catalog={catalog} reload={reload}><Button variant="outline">{connected ? 'Manage connection' : 'Connect'}</Button></ConnectDrawer>
        {actions}
      </>} />
  );
}

/** Tiles of tools: side by side where there is room. */
const ToolTiles = ({children}: {children: ReactNode}) => (
  <div className="@container"><div className="grid items-start gap-2.5 md:gap-3.5 @3xl:grid-cols-2">{children}</div></div>
);

/** An app that brings its own tools: its switches, a test, and the guidance for the model. */
function OwnApp({item, ...props}: AppProps & {item?: Connector}) {
  const {app, reload} = props;
  const org = useOrgId();
  const [query, setQuery] = useState('');
  const {busy, error, run} = useToolAction(reload);
  if (!item) return <><AppHeader {...props} on={0} total={0} /><Alert>Connect {app.name} to use its tools.</Alert></>;
  const draftOnly = item.tools.every(({audience}) => audience === 'draft');
  const tools = <OwnAppTools item={item} query={query} busy={busy} onToggle={(name, enabled) => void run(() => switchTool(org, name, enabled, item))} />;
  return (
    <>
      <AppHeader {...props} on={item.tools.filter(({enabled}) => enabled).length} total={item.tools.length}
        info={draftOnly ? 'Only signed-in members can use it, in Draft chat.' : <>
          <p>{APPLIES}</p>
          <p>Signed-in members can use these tools. Visitors get only the ones marked Visitors too, on a channel whose version includes them.</p>
          <p>A change needs every value written in the message and exactly one matching record. A delete waits for a press of Delete in the chat.</p>
        </>} />
      <SettingsTabs id="app" label="Tool sections" items={draftOnly ? SECTIONS.filter(({value}) => value !== 'test') : SECTIONS}>
        {(section) => (
          <>
            <div hidden={section !== 'tools'} className="space-y-2.5 md:space-y-3.5">
              {error && <Alert tone="danger" title="Changes were not saved">{error}</Alert>}
              {!!item.new_tools && <Alert>New tools are available. Open Manage connection and test it to list them, switched off.</Alert>}
              {item.tools.length > 9 && <SearchInput label={`Search ${app.name} tools`} className="sm:w-64" value={query} onChange={setQuery} />}
              {item.tools.length > 1 ? <ToolTiles>{tools}</ToolTiles> : tools}
            </div>
            {!draftOnly && <div hidden={section !== 'test'}><ConnectorTest key={item.revision} item={item} /></div>}
            <div hidden={section !== 'instructions'}>
              <InstructionList connector={item} reload={reload} info="Sent to the model with the tool’s description."
                tools={item.tools.map(({name, label, description, instructions}) => ({name, label: label ?? name, description, saved: instructions}))} />
            </div>
          </>
        )}
      </SettingsTabs>
    </>
  );
}

/** An app that serves the shared web tools: its switches and limits, a test, and the guidance for the model. */
function WebApp({item, ...props}: AppProps & {item: Integration}) {
  const {catalog, reload} = props;
  const org = useOrgId();
  const action = useToolAction(reload);
  const {asking, onAssign, dialog} = useAssign(action);
  const {busy, error, run} = action;
  const on = servedTools(catalog, item);
  const usual = item.verified ? usualTools(catalog, item) : [];
  return (
    <>
      <AppHeader {...props} on={on.length} total={item.tools.length} actions={(usual.length > 0 || on.length > 0) && (
        <Menu>
          <MenuTrigger asChild>
            <Button variant="outline" size="icon" disabled={busy} aria-label={'Actions for ' + item.name}><MoreHorizontal aria-hidden /></Button>
          </MenuTrigger>
          <MenuContent align="end">
            {usual.length > 0 && <MenuItem onSelect={() => onAssign(usual, item.id)}><Power aria-hidden /> Turn on the usual tools</MenuItem>}
            {on.length > 0 && <MenuItem onSelect={() => onAssign(on, null)}><PowerOff aria-hidden /> Turn off all its tools</MenuItem>}
          </MenuContent>
        </Menu>
      )} />
      <SettingsTabs id="app" label="Tool sections" items={SECTIONS}>
        {(section) => (
          <>
            <div hidden={section !== 'tools'} className="space-y-2.5 md:space-y-3.5">
              {!item.verified && <Alert>{item.connected ? 'Test the connection before turning on its tools.' : `Connect ${item.name} to use its tools.`}</Alert>}
              {error && !asking && <Alert tone="danger" title="Changes were not saved">{error}</Alert>}
              <ToolTiles>
                <WebAppTools catalog={catalog} item={item} busy={busy}
                  onAssign={(tool, provider) => onAssign([tool], provider)}
                  onLimits={(limits) => void run(() => updateTools(org, {limits, provider: item.id}))} />
              </ToolTiles>
              <Tile>
                <TileHeader title="Web calls per turn"
                  info={`Counts every web app, with up to one crawl or research request. ${item.name} receives search terms or addresses and may charge per request.`}
                  actions={<Select aria-label="Web calls per turn" className="h-8 w-auto" disabled={busy} value={String(catalog.web_call_limit)}
                    options={Array.from({length: item.max_calls}, (_, i) => i + 1).map((n) => ({value: String(n), label: n === 1 ? '1 call' : n + ' calls'}))}
                    onValueChange={(value) => void run(() => updateTools(org, {web_call_limit: Number(value)}))} />} />
              </Tile>
            </div>
            <div hidden={section !== 'test'}><WebTest catalog={catalog} item={item} /></div>
            <div hidden={section !== 'instructions'}>
              <InstructionList reload={reload} info="Sent to the model with the tool’s description, whichever app serves the tool."
                tools={appTools(item).map(({id, name, detail}) => ({
                  name: 'web.' + id, label: name, description: catalog.descriptions?.['web.' + id] ?? detail, saved: catalog.instructions?.['web.' + id],
                }))} />
            </div>
          </>
        )}
      </SettingsTabs>
      {dialog}
    </>
  );
}

/** Old links to the single Web search tool open the app they named, or the list. */
export function WebSearchRedirect() {
  const provider = useSearchParams()[0].get('integration');
  return <Navigate replace to={provider ? appPath(provider) : '/tools'} />;
}
