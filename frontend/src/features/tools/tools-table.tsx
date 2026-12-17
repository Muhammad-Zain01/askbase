import {BookOpen, Code, Globe, Plug, Server, Settings2, Trash2, type LucideIcon} from 'lucide-react';
import {Link} from 'react-router';
import {Switch} from '@/ui/switch';
import type {Connector, ToolCatalog} from '@/lib/api/tools';
import {Badge} from '@/ui/badge';
import {activeCapabilities, connectionStatus} from './web-tools';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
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

export function ToolsTable({catalog, onConfigure, onRemove, onToggle, onManage, busy}: {
  busy: boolean;
  onToggle: (name: string, enabled: boolean, connector?: Connector) => void;
  onManage: (item: Connector) => void;
  catalog: ToolCatalog;
  onConfigure: () => void;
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
              <ToolName icon={BookOpen} name="Knowledge retrieval" detail="Searches the selected index. Visitors use the release their channel serves." />
            </TableCell>
            <TableCell data-label="Integration">Built-in</TableCell>
            <TableCell data-label="Available in">{catalog.knowledge_enabled ? 'All chats' : 'Latest and releases'}</TableCell>
            <TableCell data-label="Draft chat">{toggle('Knowledge retrieval', 'knowledge', catalog.knowledge_enabled)}</TableCell>
            <TableCell className="text-right">
              <Link to="/channels#answers" className={buttonVariants({variant: 'ghost', size: 'sm'})}>
                <Settings2 aria-hidden />
                Configure
              </Link>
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
                : (catalog.scraper ? 'Single-page imports only' : 'Paused')}</TableCell>
              <TableCell data-label="Draft chat">{toggle('Web search', 'web', catalog.web_enabled)}</TableCell>
              <TableCell className="text-right">
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" disabled={busy} aria-label="Configure web search" onClick={onConfigure}>
                    <Settings2 aria-hidden />
                    Configure
                  </Button>
                  <Button variant="ghost" size="icon-sm" disabled={busy} aria-label="Remove web search" onClick={onRemove}>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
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
            const label = item.kind === 'api' ? item.name : op.name;
            const action = op.changed ? 'Review' : 'Manage';
            return (
              <TableRow key={op.model_name}>
                <TableCell><ToolName icon={item.kind === 'api' ? Plug : Server} name={label} detail={op.description} /></TableCell>
                <TableCell data-label="Integration" className="break-words">{item.kind === 'api' ? 'Custom API' : 'MCP · ' + item.name}</TableCell>
                <TableCell data-label="Available in">Draft chat</TableCell>
                <TableCell data-label="Draft chat">{toggle(item.name + ' ' + op.name, op.name, op.enabled, item, op.changed)}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" disabled={busy} aria-label={action + ' ' + item.name + ' ' + op.name} onClick={() => onManage(item)}>
                    <Settings2 aria-hidden />{action}
                  </Button>
                </TableCell>
              </TableRow>
            );
          }))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
