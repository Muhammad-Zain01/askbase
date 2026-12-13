import {BookOpen, Globe, Settings2, Trash2, type LucideIcon} from 'lucide-react';
import {Link} from 'react-router';
import type {Integration} from '@/lib/api/tools';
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

export function ToolsTable({active, onRemove}: {active?: Integration; onRemove: () => void}) {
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
                Always on
              </Badge>
            </TableCell>
            <TableCell className="text-right">
              <Link to="/assistant" className={buttonVariants({variant: 'ghost', size: 'sm'})}>
                <Settings2 aria-hidden />
                Configure
              </Link>
            </TableCell>
          </TableRow>
          {active && (
            <TableRow>
              <TableCell>
                <ToolName icon={Globe} name="Web page reader" detail="Reads a page from an approved website." />
              </TableCell>
              <TableCell data-label="Integration">{active.name}</TableCell>
              <TableCell data-label="Available in">Draft chat, single-page imports</TableCell>
              <TableCell>
                <Badge tone="success" dot>
                  Active
                </Badge>
              </TableCell>
              <TableCell className="text-right">
                <Button variant="ghost" size="sm" onClick={onRemove}>
                  <Trash2 aria-hidden />
                  Remove
                </Button>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
