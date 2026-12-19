import {Link} from 'react-router';
import {ConnectorChoices} from '@/features/tools/tool-drawer';
import {connectorPath, webSearchPath} from '@/features/tools/tool-path';
import {getTools} from '@/lib/api/tools';
import {useResource} from '@/lib/use-resource';
import {useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardHeader} from '@/ui/card';

/**
 * The organization's connections. Each row opens the tool page where that connection is set up, tested and switched
 * on; connecting a new MCP server or Custom API opens its page when it is saved.
 */
export function Integrations() {
  const org = useOrgId();
  const {data, loading, error} = useResource(org, (signal) => getTools(org, signal));
  return (
    <Card>
      <CardHeader
        title="Integrations"
        info="Connect and test web providers here. Review new tools before enabling them."
        actions={
          <Link className="text-link text-xs" to="/tools">
            Open Tools
          </Link>
        }
      />
      {loading ? (
        <p className="p-4 text-xs" role="status">
          Loading integrations…
        </p>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="divide-y divide-border">
        {data?.integrations.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-sm font-medium">{row.name}</span>
              <Badge dot tone={row.verified ? 'success' : 'neutral'}>
                {row.verified ? 'Verified' : row.connected ? 'Needs test' : 'Not connected'}
              </Badge>
            </div>
            <Link className={buttonVariants({variant: 'outline', size: 'sm', className: 'ml-auto'})}
              to={webSearchPath(row.id)} aria-label={`${row.connected ? 'Manage' : 'Connect'} ${row.name}`}>
              {row.connected ? 'Manage' : 'Connect'}
            </Link>
          </div>
        ))}
        {data?.connectors.map((connector) => (
          <div key={connector.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="break-all text-sm font-medium">{connector.name}</span>
            <span className="text-xs text-muted">{connector.kind === 'mcp' ? 'MCP server' : connector.kind === 'supabase' ? 'Supabase' : 'Custom API'}</span>
            <Badge dot tone="neutral">{connector.tools.filter((t) => t.enabled).length} of {connector.tools.length} on</Badge>
            <Link className={buttonVariants({variant: 'outline', size: 'sm', className: 'ml-auto'})}
              to={connectorPath(connector)} aria-label={'Manage ' + connector.name}>Manage</Link>
          </div>
        ))}
        {data && <ConnectorChoices projects={data.connectors} available={data.supabase_available} />}
      </div>
    </Card>
  );
}
