import {Wrench} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {getTools, type ToolCatalog} from '@/lib/api/tools';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Tile} from '@/ui/tile';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {BackLink} from '@/app/shell/back-link';
import {ScrollPage} from '@/app/shell/scroll-page';

/**
 * The frame of a tool's own page: a way back to the table, and the organization's tool catalog, loaded once for the
 * page. Everything shown comes from that catalog, so an address that is not in it, including another organization's
 * connection, is "not found".
 */
export function ToolPage({children}: {children: (catalog: ToolCatalog, reload: () => void) => ReactNode}) {
  const org = useOrgId();
  const {data, error, loading, reload} = useResource(org, (signal) => getTools(org, signal));
  return (
    <ScrollPage>
      <BackLink to="/tools">Tools</BackLink>
      {error && !data ? (
        <Alert tone="danger" title="Could not load this tool" action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>}>{error}</Alert>
      ) : !data ? (
        loading ? <Skeleton role="status" aria-label="Loading tool" className="h-56 rounded-xl" /> : null
      ) : (
        children(data, reload)
      )}
    </ScrollPage>
  );
}

export function ToolNotFound() {
  return (
    <Tile>
      <EmptyState icon={<Wrench aria-hidden />} title="Tool not found" description="This organization has no tool at this address. It may have been disconnected.">
        <Link to="/tools" className={buttonVariants({variant: 'outline', size: 'sm'})}>Back to tools</Link>
      </EmptyState>
    </Tile>
  );
}
