import {Navigate, useParams, useSearchParams} from 'react-router';
import {APPS} from '@/features/integrations/apps';
import {ConnectDrawer} from '@/features/integrations/connect-drawer';
import {useOrgId} from '@/features/organizations/organization-context';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {WebTest} from '@/features/tools/built-in-tests';
import {ModelInstructions} from '@/features/tools/model-instructions';
import {ToolNotFound, ToolPage} from '@/features/tools/tool-page';
import {appPath} from '@/features/tools/tool-path';
import {useAssign} from '@/features/tools/use-assign';
import {useToolAction} from '@/features/tools/use-tool-action';
import {WebAppTools} from '@/features/tools/web-app-tools';
import {capabilities, connectionStatus} from '@/features/tools/web-tools';
import {updateTools, type Integration, type ToolCatalog} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {Select} from '@/ui/select';
import {PageHeader} from '../shell/page-header';

/** `/tools/apps/:app`: one integrated app with its tools, limits, a test and the guidance for the model. */
export function AppPage() {
  const {app: id} = useParams();
  const app = APPS.find((item) => item.id === id);
  return (
    <ToolPage>
      {(catalog, reload) => {
        const item = catalog.integrations.find((integration) => integration.id === app?.id);
        if (!app || !item) return <ToolNotFound />;
        return (
          <>
            <PageHeader title={app.name} description={app.description}
              actions={<ConnectDrawer item={item} reload={reload}><Button variant="outline">{item.connected ? 'Manage connection' : 'Connect'}</Button></ConnectDrawer>} />
            <SettingsTabs id="app" label="Tool sections" items={[{value: 'tools', label: 'Tools'}, {value: 'test', label: 'Test'}, {value: 'instructions', label: 'Model instructions'}]}>
              {(section) => (
                <>
                  <div hidden={section !== 'tools'}><WebTools catalog={catalog} item={item} reload={reload} /></div>
                  <div hidden={section !== 'test'}><WebTest catalog={catalog} item={item} /></div>
                  <div hidden={section !== 'instructions'}>
                    <Card>
                      <CardHeader title="Model instructions" description="Guidance for each web tool. It applies whichever app serves the tool." />
                      <div className="divide-y divide-border px-(--pad)">
                        {capabilities.map(({id: key, name, detail}) => (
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

function WebTools({catalog, item, reload}: {catalog: ToolCatalog; item: Integration; reload: () => void}) {
  const org = useOrgId();
  const action = useToolAction(reload);
  const {asking, onAssign, dialog} = useAssign(action);
  const {busy, error, run} = action;
  return (
    <Card>
      <CardHeader title="Tools" info="Changes apply to the next Draft chat message. A published version keeps the tools it was made with."
        actions={<Badge dot tone={item.verified ? 'success' : item.connected ? 'warning' : 'neutral'}>{connectionStatus(item)}</Badge>} />
      {!item.verified && <Alert className="m-(--pad)">{item.connected ? 'Test the connection before turning on its tools.' : `Connect ${item.name} to use its tools.`}</Alert>}
      {error && !asking && <Alert tone="danger" title="Changes were not saved" className="m-(--pad)">{error}</Alert>}
      <WebAppTools catalog={catalog} item={item} busy={busy}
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
