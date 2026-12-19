import {BookOpen, Code, Database, Globe, MoreHorizontal, Plug, Server, Settings2, Trash2, type LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {Switch} from '@/ui/switch';
import type {Connector, ToolCatalog} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {activeCapabilities, connectionStatus} from './web-tools';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {connectorPath, KNOWLEDGE_PATH, WEB_SEARCH_PATH} from './tool-path';
import {Table, TableBody, TableCell, TableFrame, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

function ToolName({icon: Icon, name, detail}: {icon: LucideIcon; name: string; detail: string}) {
  return (
    <div className="flex items-center gap-3">
      <Icon className="size-4 shrink-0 text-muted" aria-hidden />
      <div className="min-w-0 break-words">
        <div className="font-medium">{name}</div>
        <div className="text-xs text-muted">{detail}</div>
      </div>
    </div>
  );
}

/** A row's menu. Configure opens the tool's own page; the other commands act at once. */
function RowMenu({label, to, busy, children}: {label: string; to: string; busy: boolean; children?: ReactNode}) {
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

export function ToolsTable({catalog, onRemove, onToggle, busy}: {
  busy: boolean;
  onToggle: (name: string, enabled: boolean, connector?: Connector) => void;
  catalog: ToolCatalog;
  onRemove: () => void;
}) {
  const active = activeCapabilities(catalog);
  const integrations = catalog.integrations.filter((item) => active.some(({id}) => catalog[id] === item.id));
  const summary = active.map(({name}) => name).join(' · ');
  const topicSearch = catalog.search_web || catalog.search_news;
  function toggle(label: string, name: string, enabled: boolean, item?: Connector, changed = false) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Switch checked={enabled} disabled={busy || changed} aria-label={label + ' in draft chat'}
          onClick={() => onToggle(name, !enabled, item)} />
        <span className="text-xs text-muted">{enabled ? 'On' : 'Off'}</span>
        {changed && <Badge tone="warning">Definition changed</Badge>}
      </div>
    );
  }

  return (
    <TableFrame>
      <Table stack aria-label="Assistant tools">
        <TableHead>
          <TableRow>
            <TableHeaderCell>Tool</TableHeaderCell>
            <TableHeaderCell>Integration</TableHeaderCell>
            <TableHeaderCell>Available in</TableHeaderCell>
            <TableHeaderCell>Draft chat</TableHeaderCell>
            <TableHeaderCell>
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell>
              <ToolName icon={BookOpen} name="Knowledge retrieval" detail="Searches the indexed passages. Visitors use the version their channel serves." />
            </TableCell>
            <TableCell data-label="Integration">Built-in</TableCell>
            <TableCell data-label="Available in">{catalog.knowledge_enabled ? 'Draft chat and versions' : 'Versions only'}</TableCell>
            <TableCell data-label="Draft chat">{toggle('Knowledge retrieval', 'knowledge', catalog.knowledge_enabled)}</TableCell>
            <TableCell className="text-right">
              <RowMenu label="Knowledge retrieval" to={KNOWLEDGE_PATH} busy={busy} />
            </TableCell>
          </TableRow>
          {active.length > 0 && (
            <TableRow>
              <TableCell>
                <ToolName icon={Globe} name="Web search" detail={topicSearch ? summary : summary + ' · General and news search are off'} />
              </TableCell>
              <TableCell data-label="Integration">
                {integrations.map((item) => item.name).join(', ')}
                <div className="mt-1 flex flex-wrap gap-1">
                  {integrations.map(item => <Badge key={item.id} dot tone={item.verified ? 'success' : 'warning'}>{connectionStatus(item)}</Badge>)}
                </div>
              </TableCell>
              <TableCell data-label="Available in">{catalog.web_enabled
                ? (catalog.scraper ? 'Draft chat, single-page imports' : 'Draft chat')
                : (catalog.scraper ? 'Single-page imports' : 'Draft paused')} · Selected versions</TableCell>
              <TableCell data-label="Draft chat">{toggle('Web search', 'web', catalog.web_enabled)}</TableCell>
              <TableCell className="text-right">
                <RowMenu label="Web search" to={WEB_SEARCH_PATH} busy={busy}>
                  <MenuSeparator />
                  <MenuItem tone="danger" onSelect={onRemove}><Trash2 aria-hidden /> Remove</MenuItem>
                </RowMenu>
              </TableCell>
            </TableRow>
          )}
          {catalog.python_tools.map((op) => (
            <TableRow key={op.name}>
              <TableCell><ToolName icon={Code} name={op.label} detail={op.description} /></TableCell>
              <TableCell data-label="Integration">Python</TableCell>
              <TableCell data-label="Available in">Draft chat</TableCell>
              <TableCell data-label="Draft chat">{toggle(op.label, op.name, op.enabled)}</TableCell>
              <TableCell />
            </TableRow>
          ))}
          {catalog.connectors.flatMap((item) => item.tools.map((op) => {
            const label = item.kind === 'api' ? item.name : op.label ?? op.name;
            const accessibleName = item.name + ' ' + (op.label ?? op.name);
            const unavailable = item.kind !== 'supabase' ? '' : !catalog.supabase_available ? 'Disabled on this installation'
              : item.suspended || op.held ? 'Suspended everywhere' : op.stale ? 'Schema changed' : '';
            return (
              <TableRow key={op.model_name}>
                <TableCell><ToolName icon={item.kind === 'api' ? Plug : item.kind === 'supabase' ? Database : Server} name={label} detail={op.description} /></TableCell>
                <TableCell data-label="Integration" className="break-words">{item.kind === 'api' ? 'Custom API' : (item.kind === 'supabase' ? 'Supabase · ' : 'MCP · ') + item.name}</TableCell>
                <TableCell data-label="Available in">Draft chat · Selected versions</TableCell>
                <TableCell data-label="Draft chat">{unavailable ? <Badge tone="warning">{unavailable}</Badge> : toggle(accessibleName, op.name, op.enabled, item, op.changed)}</TableCell>
                <TableCell className="text-right">
                  <RowMenu label={accessibleName} to={connectorPath(item, op.name)} busy={busy} />
                </TableCell>
              </TableRow>
            );
          }))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
