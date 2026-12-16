import {BookOpen, Globe, Settings2, Trash2, type LucideIcon} from 'lucide-react';
import {Link} from 'react-router';
import type {DocumentTool} from '@/lib/api/document-tools';
import type {ToolCatalog} from '@/lib/api/tools';
import {documentTools} from './document-tools';
import {activeCapabilities} from './web-tools';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Table, TableBody, TableCell, TableFrame, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

function ToolName({icon: Icon, name, detail}: {icon: LucideIcon; name: string; detail: string}) {
  return (
    <div className="flex items-center gap-3">
      <Icon className="size-4 shrink-0 text-muted" aria-hidden />
      <div>
        <div className="font-medium">{name}</div>
        <div className="text-xs text-muted">{detail}</div>
      </div>
    </div>
  );
}

export function ToolsTable({catalog, documents = [], onConfigure, onRemove, onConfigureDocument, onRemoveDocument}: {
  catalog: ToolCatalog;
  documents?: DocumentTool[];
  onConfigureDocument?: (tool: DocumentTool) => void;
  onRemoveDocument?: (tool: DocumentTool) => void;
  onConfigure: () => void;
  onRemove: () => void;
}) {
  const active = activeCapabilities(catalog);
  const integrations = catalog.integrations.filter((item) => active.some(({id}) => catalog[id] === item.id));
  const summary = active.map(({name}) => name).join(' · ');
  const topicSearch = catalog.search_web || catalog.search_news;
  return (
    <TableFrame>
      <Table stack aria-label="Assistant tools">
        <TableHead>
          <TableRow>
            <TableHeaderCell>Tool</TableHeaderCell>
            <TableHeaderCell>Integration</TableHeaderCell>
            <TableHeaderCell>Available in</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell>
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell>
              <ToolName icon={BookOpen} name="Knowledge retrieval" detail="Searches the selected index. Visitors use the live release." />
            </TableCell>
            <TableCell data-label="Integration">Built-in</TableCell>
            <TableCell data-label="Available in">All chats</TableCell>
            <TableCell>
              <Badge tone="success" dot>
                Available
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <Link to="/assistant#answers" className={buttonVariants({variant: 'ghost', size: 'sm'})}>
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
              <TableCell data-label="Integration">{integrations.map((item) => item.name).join(', ')}</TableCell>
              <TableCell data-label="Available in">{catalog.scraper ? 'Draft chat, single-page imports' : 'Draft chat'}</TableCell>
              <TableCell><Badge tone="success" dot>Active</Badge></TableCell>
              <TableCell className="text-right">
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" aria-label="Configure web search" onClick={onConfigure}>
                    <Settings2 aria-hidden />
                    Configure
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label="Remove web search" onClick={onRemove}>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )}
          {documents.filter((tool) => tool.enabled).map((tool) => (
            <TableRow key={tool.id}>
              <TableCell>
                <ToolName icon={documentTools[tool.id].icon} name={tool.name} detail={documentTools[tool.id].detail} />
              </TableCell>
              <TableCell data-label="Integration" className="[overflow-wrap:anywhere]">{tool.account}</TableCell>
              <TableCell data-label="Available in">Draft chat</TableCell>
              <TableCell><Badge tone="success" dot>Active</Badge></TableCell>
              <TableCell className="text-right">
                <div className="flex justify-end gap-1">
                  <Button variant="ghost" size="sm" aria-label={`Configure ${tool.name}`} onClick={() => onConfigureDocument?.(tool)}>
                    <Settings2 aria-hidden />
                    Configure
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Remove ${tool.name}`} onClick={() => onRemoveDocument?.(tool)}>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
