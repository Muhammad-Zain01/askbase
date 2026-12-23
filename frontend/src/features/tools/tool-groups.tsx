import {BookOpen, ChevronRight, Code, MoreHorizontal, Plug, Settings2} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {AppLogo} from '@/features/integrations/app-logo';
import {appConnector, appStatus, byCategory, type App} from '@/features/integrations/apps';
import type {Connector, ToolCatalog} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card} from '@/ui/card';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Switch} from '@/ui/switch';
import {ModelInstructions} from './model-instructions';
import {appPath, connectorPath, KNOWLEDGE_PATH} from './tool-path';
import {ToolRow} from './tool-row';
import {activeCapabilities, servedTools} from './web-tools';

/** A row's menu. Configure opens the tool's own page. */
function ToolMenu({label, to, busy}: {label: string; to: string; busy: boolean}) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={'Actions for ' + label}><MoreHorizontal aria-hidden /></Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem asChild><Link to={to}><Settings2 aria-hidden /> Configure</Link></MenuItem>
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

/** A connected app: how many of its tools are on, and the way to its page, where each one is switched. */
function AppRow({app, status, detail = app.description, on, total, badges}: {
  app: App;
  status: {label: string; tone: 'success' | 'warning'};
  detail?: string;
  on: number;
  total: number;
  badges?: ReactNode;
}) {
  return (
    <li className="relative flex items-center gap-x-3.5 gap-y-1.5 px-(--pad) py-3.5 transition-colors max-sm:flex-wrap first:rounded-t-[inherit] last:rounded-b-[inherit] hover:bg-primary/5">
      <AppLogo app={app} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
          <Link to={appPath(app.id)} className="outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary">{app.name}</Link>
          <Badge dot tone={status.tone}>{status.label}</Badge>
          {badges}
        </div>
        <p className="mt-0.5 text-xs text-muted">{detail}</p>
      </div>
      <span className="shrink-0 text-xs text-muted tabular-nums max-sm:order-last max-sm:basis-full max-sm:pl-[3.375rem]">{on} of {total} on</span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </li>
  );
}

/** What the assistant can use in Draft chat. A connected app is one row that opens its page; the other tools are switched here. */
export function ToolGroups({catalog, busy, reload, onToggle}: {
  catalog: ToolCatalog;
  busy: boolean;
  reload: () => void;
  onToggle: (name: string, enabled: boolean, connector?: Connector) => void;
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
          const status = appStatus(catalog, app);
          if (!status) return [];
          const own = appConnector(catalog, app);
          if (own) {
            return [<AppRow key={app.id} app={app} status={status} on={own.tools.filter(({enabled}) => enabled).length} total={own.tools.length}
              badges={<>
                {own.tools.some(({visitors}) => visitors) && <Badge>Visitors allowed</Badge>}
                {own.tools.some(({changed}) => changed) && <Badge tone="warning">Definition changed</Badge>}
                {!!own.new_tools && <Badge>New tools</Badge>}
              </>} />];
          }
          const item = catalog.integrations.find(({id}) => id === app.id);
          return item ? [<AppRow key={app.id} app={app} status={status} on={servedTools(catalog, item).length} total={item.tools.length}
            detail={item.verified ? undefined : 'Test the connection before turning on its tools.'} />] : [];
        });
        if (!connected.length) return null;
        return (
          <Group key={category} title={category} action={web && apps.some(({ownTools}) => !ownTools) && (
            <div className="flex items-center gap-2 text-xs text-muted">
              {catalog.web_enabled ? 'On in draft chat' : 'Paused in draft chat'}
              <Switch checked={catalog.web_enabled} disabled={busy} aria-label={category + ' in draft chat'} onClick={() => onToggle('web', !catalog.web_enabled)} />
            </div>
          )}>
            <Card><ul className="divide-y divide-border">{connected}</ul></Card>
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
