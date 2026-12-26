import {BookOpen, Code, Plug} from 'lucide-react';
import {AppLogo} from '@/features/integrations/app-logo';
import {APPS, appConnector, appStatus} from '@/features/integrations/apps';
import type {Connector, ToolCatalog} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {RoundIcon} from '@/ui/round-icon';
import {Switch} from '@/ui/switch';
import {ModelInstructions} from './model-instructions';
import {NoMatchingTools} from './no-matching-tools';
import {ToolMenu} from './remove-tool';
import {ToolCard} from './tool-card';
import {toolMatches} from './tool-match';
import {appPath, connectorPath, KNOWLEDGE_PATH} from './tool-path';
import {appTools, servedTools} from './web-tools';

const KNOWLEDGE = {name: 'Knowledge retrieval', detail: 'Your documents and websites'};
const CHANGED = <Badge tone="warning">Definition changed</Badge>;

/** What the assistant can use in Draft chat, one card each. A connected app opens its page, where each of its tools is
 * switched; the other tools are switched here. A search also finds an app by the tools on its page. */
export function ToolGroups({catalog, query = '', busy, reload, onToggle}: {
  catalog: ToolCatalog;
  /** Shows only the tools that match. */
  query?: string;
  busy: boolean;
  reload: () => void;
  onToggle: (name: string, enabled: boolean, connector?: Connector) => void;
}) {
  const toggle = (label: string, enabled: boolean, onClick: () => void, disabled = busy) =>
    <Switch checked={enabled} disabled={disabled} aria-label={label + ' in draft chat'} onClick={onClick} />;
  const cards = [
    ...(toolMatches(query, KNOWLEDGE.name, KNOWLEDGE.detail) ? [
      <ToolCard key="knowledge" icon={<RoundIcon><BookOpen /></RoundIcon>} {...KNOWLEDGE} to={KNOWLEDGE_PATH}
        control={toggle(KNOWLEDGE.name, catalog.knowledge_enabled, () => onToggle('knowledge', !catalog.knowledge_enabled))} />,
    ] : []),
    ...APPS.flatMap((app) => {
      const status = appStatus(catalog, app);
      if (!status) return [];
      const own = appConnector(catalog, app);
      const item = catalog.integrations.find(({id}) => id === app.id);
      const inside = own ? own.tools.map((tool) => `${tool.label ?? tool.name} ${tool.description}`)
        : item ? appTools(item).map(({name, detail}) => `${name} ${detail}`) : [];
      if (!toolMatches(query, app.name, app.description, ...inside)) return [];
      const on = own ? own.tools.filter(({enabled}) => enabled).length : item ? servedTools(catalog, item).length : 0;
      return [
        <ToolCard key={app.id} icon={<AppLogo app={app} />} name={app.name} detail={app.description} to={appPath(app.id)}
          badge={<>
            {own?.tools.some(({changed}) => changed) && CHANGED}
            {!!own?.new_tools && <Badge>New tools</Badge>}
          </>}
          control={status.tone === 'warning' ? <Badge dot tone="warning">{status.label}</Badge>
            : <span className="text-xs text-muted tabular-nums">{on ? `${on} on` : 'Off'}</span>}
          menu={<ToolMenu app={app} connector={own} disabled={busy} reload={reload} />} />,
      ];
    }),
    ...catalog.python_tools.filter((op) => toolMatches(query, op.label, op.description)).map((op) => (
      <ToolCard key={op.name} icon={<RoundIcon><Code /></RoundIcon>} name={op.label} detail={op.description}
        control={toggle(op.label, op.enabled, () => onToggle(op.name, !op.enabled))}>
        <ModelInstructions name={'python.' + op.name} label={op.label} saved={catalog.instructions?.['python.' + op.name]}
          description={op.description} reload={reload} disabled={busy} />
      </ToolCard>
    )),
    ...catalog.connectors.filter(({kind}) => kind === 'api').flatMap((item) => item.tools
      .filter((op) => toolMatches(query, item.name, op.name, op.description)).map((op) => (
        <ToolCard key={op.model_name} icon={<RoundIcon><Plug /></RoundIcon>} name={item.name} detail={op.description} to={connectorPath(item)}
          badge={op.changed && CHANGED}
          control={toggle(item.name + ' ' + op.name, op.enabled, () => onToggle(op.name, !op.enabled, item), busy || op.changed)}
          menu={<ToolMenu item={item} disabled={busy} reload={reload} />} />
      ))),
  ];
  if (!cards.length) return <NoMatchingTools />;
  return (
    <div className="@container">
      <ul aria-label="Tools" className="grid gap-2.5 md:gap-3.5 @xl:grid-cols-2 @4xl:grid-cols-3">{cards}</ul>
    </div>
  );
}
