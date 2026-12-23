import {BookOpen, Code, MoreHorizontal, Plug, Power, PowerOff, Settings2} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {AppLogo} from '@/features/integrations/app-logo';
import {appConnector, byCategory, type App} from '@/features/integrations/apps';
import type {Connector, Integration, ToolCatalog, WebTool} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card} from '@/ui/card';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Switch} from '@/ui/switch';
import {ModelInstructions} from './model-instructions';
import {OwnAppTools} from './own-app-tools';
import {appPath, connectorPath, KNOWLEDGE_PATH} from './tool-path';
import {ToolRow} from './tool-row';
import {WebAppTools} from './web-app-tools';
import {activeCapabilities, connectionStatus, usualTools} from './web-tools';

/** A row's or app's menu. Configure opens its own page; the other commands act at once. */
function ToolMenu({label, to, busy, children}: {label: string; to: string; busy: boolean; children?: ReactNode}) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={'Actions for ' + label}><MoreHorizontal aria-hidden /></Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem asChild><Link to={to}><Settings2 aria-hidden /> Configure</Link></MenuItem>
        {children}
      </MenuContent>
    </Menu>
  );
}

function Group({title, action, children}: {title: string; action?: ReactNode; children: ReactNode}) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-muted">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function WebApp({app, item, catalog, busy, onAssign}: {
  app: App;
  item: Integration;
  catalog: ToolCatalog;
  busy: boolean;
  onAssign: (tools: WebTool[], provider: string | null) => void;
}) {
  const on = activeCapabilities(catalog).filter(({id}) => catalog[id] === item.id).map(({id}) => id);
  const usual = usualTools(catalog, item);
  return (
    <Card>
      <div className="flex items-center gap-3.5 border-b border-border px-(--pad) py-3">
        <AppLogo app={app} />
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold tracking-tight">
            {app.name} <Badge dot tone={item.verified ? 'success' : 'warning'}>{connectionStatus(item)}</Badge>
          </h3>
          <p className="text-xs text-muted">{item.verified ? app.description : 'Test the connection before turning on its tools.'}</p>
        </div>
        <ToolMenu label={app.name} to={appPath(app.id)} busy={busy}>
          {item.verified && usual.length > 0 && <MenuItem onSelect={() => onAssign(usual, item.id)}><Power aria-hidden /> Turn on the usual tools</MenuItem>}
          {on.length > 0 && <MenuItem onSelect={() => onAssign(on, null)}><PowerOff aria-hidden /> Turn off all its tools</MenuItem>}
        </ToolMenu>
      </div>
      <WebAppTools catalog={catalog} item={item} busy={busy} onAssign={(tool, provider) => onAssign([tool], provider)} />
    </Card>
  );
}

function OwnApp({app, item, busy, onToggle}: {app: App; item: Connector; busy: boolean; onToggle: (name: string, enabled: boolean, connector: Connector) => void}) {
  return (
    <Card>
      <div className="flex items-center gap-3.5 border-b border-border px-(--pad) py-3">
        <AppLogo app={app} />
        <div className="min-w-0 flex-1">
          <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold tracking-tight">{app.name} <Badge dot tone="success">Connected</Badge></h3>
          <p className="text-xs text-muted">{app.description}</p>
        </div>
        <ToolMenu label={app.name} to={appPath(app.id)} busy={busy} />
      </div>
      <OwnAppTools item={item} busy={busy} onToggle={(name, enabled) => onToggle(name, enabled, item)} />
    </Card>
  );
}

/** Every tool the assistant could use in Draft chat, under the app it comes from. Only connected apps are listed. */
export function ToolGroups({catalog, busy, reload, onToggle, onAssign}: {
  catalog: ToolCatalog;
  busy: boolean;
  reload: () => void;
  onToggle: (name: string, enabled: boolean, connector?: Connector) => void;
  onAssign: (tools: WebTool[], provider: string | null) => void;
}) {
  const web = activeCapabilities(catalog).length > 0;
  const custom = catalog.connectors.filter(({kind}) => kind === 'api');
  return (
    <div className="space-y-8">
      <Group title="Built-in">
        <Card>
          <ul>
            <ToolRow icon={BookOpen} name="Knowledge retrieval" detail="Searches your indexed documents and websites." label="Knowledge retrieval"
              enabled={catalog.knowledge_enabled} disabled={busy} onToggle={() => onToggle('knowledge', !catalog.knowledge_enabled)}
              actions={<ToolMenu label="Knowledge retrieval" to={KNOWLEDGE_PATH} busy={busy} />} />
          </ul>
        </Card>
      </Group>
      {byCategory().map(([category, apps]) => {
        const connected = apps.flatMap((app) => {
          const own = appConnector(catalog, app);
          if (own) return [<OwnApp key={app.id} app={app} item={own} busy={busy} onToggle={onToggle} />];
          const item = catalog.integrations.find(({id, connected}) => id === app.id && connected);
          return item ? [<WebApp key={app.id} app={app} item={item} catalog={catalog} busy={busy} onAssign={onAssign} />] : [];
        });
        if (!connected.length) return null;
        return (
          <Group key={category} title={category} action={web && apps.some(({ownTools}) => !ownTools) && (
            <div className="flex items-center gap-2 text-xs text-muted">
              {catalog.web_enabled ? 'On in draft chat' : 'Paused in draft chat'}
              <Switch checked={catalog.web_enabled} disabled={busy} aria-label={category + ' in draft chat'} onClick={() => onToggle('web', !catalog.web_enabled)} />
            </div>
          )}>
            {connected}
          </Group>
        );
      })}
      {catalog.python_tools.length > 0 && (
        <Group title="Python">
          <Card>
            <ul className="divide-y divide-border">
              {catalog.python_tools.map((op) => (
                <ToolRow key={op.name} icon={Code} name={op.label} detail={op.description} label={op.label} enabled={op.enabled} disabled={busy}
                  onToggle={() => onToggle(op.name, !op.enabled)}
                  actions={<ModelInstructions name={'python.' + op.name} label={op.label} saved={catalog.instructions?.['python.' + op.name]}
                    description={op.description} reload={reload} disabled={busy} />} />
              ))}
            </ul>
          </Card>
        </Group>
      )}
      {custom.length > 0 && (
        <Group title="Custom">
          <Card>
            <ul className="divide-y divide-border">
              {custom.flatMap((item) => item.tools.map((op) => (
                <ToolRow key={op.model_name} icon={Plug} name={item.name} detail={op.description} label={item.name + ' ' + op.name}
                  enabled={op.enabled} disabled={busy || op.changed} onToggle={() => onToggle(op.name, !op.enabled, item)}
                  badge={<>{op.method && <Badge>{op.method}</Badge>}{op.changed && <Badge tone="warning">Definition changed</Badge>}</>}
                  actions={<ToolMenu label={item.name + ' ' + op.name} to={connectorPath(item)} busy={busy} />} />
              )))}
            </ul>
          </Card>
        </Group>
      )}
    </div>
  );
}
