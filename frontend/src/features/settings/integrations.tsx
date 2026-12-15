import {useState} from 'react';
import {Link} from 'react-router';
import {ConnectorDrawer} from '@/features/tools/connector-drawer';
import {getTools} from '@/lib/api/tools';
import {useResource} from '@/lib/use-resource';
import {useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardHeader} from '@/ui/card';
import {Sheet, SheetContent} from '@/ui/sheet';
import {ConnectionEditor} from './connection-editor';

export function Integrations() {
  const org = useOrgId();
  const {data, loading, error, reload} = useResource(org, (signal) => getTools(org, signal));
  const [selected, setSelected] = useState('');
  const [remote, setRemote] = useState('');
  const [busy, setBusy] = useState(false);
  const selection = remote === 'mcp' || remote === 'api' ? remote : data?.connectors.find((c) => c.id === remote);
  const item = data?.integrations.find((row) => row.id === selected);
  return (
    <Card>
      <CardHeader
        title="Integrations"
        description="Connect and test a service here, then add its tool from the Tools page."
        actions={
          <Link className="text-xs underline" to="/tools">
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
            <span className="text-sm font-medium">{row.name}</span>
            <Badge dot tone={row.verified ? 'success' : 'neutral'}>
              {row.verified ? 'Verified' : row.connected ? 'Needs test' : 'Not connected'}
            </Badge>
            <Link className={buttonVariants({variant: 'ghost', size: 'sm', className: 'ml-auto'})}
              to={'/tools?integration=' + encodeURIComponent(row.id)} aria-label={'Configure ' + row.name + ' capabilities'}>
              Capabilities
            </Link>
            <Button
              size="sm"
              variant="outline"
              aria-label={`${row.connected ? 'Manage' : 'Connect'} ${row.name}`}
              onClick={() => setSelected(row.id)}
            >
              {row.connected ? 'Manage' : 'Connect'}
            </Button>
          </div>
        ))}
        {data?.connectors.map((connector) => (
          <div key={connector.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="break-all text-sm font-medium">{connector.name}</span>
            <span className="text-xs text-muted">{connector.kind === 'mcp' ? 'MCP server' : 'Custom API'}</span>
            <Badge dot tone="neutral">{connector.tools.filter((t) => t.enabled).length} of {connector.tools.length} on</Badge>
            <Button className="ml-auto" variant="outline" size="sm" aria-label={'Manage ' + connector.name} onClick={() => setRemote(connector.id)}>Manage</Button>
          </div>
        ))}
        {data && <div className="flex flex-wrap gap-2 px-4 py-3">
          <Button size="sm" variant="outline" onClick={() => setRemote('mcp')}>Connect MCP server</Button>
          <Button size="sm" variant="outline" onClick={() => setRemote('api')}>Connect custom API</Button>
        </div>}
      </div>
      <Sheet open={!!selection} onOpenChange={(open) => {if (!open && !busy) setRemote('');}}>
        {selection && <ConnectorDrawer key={remote} selection={selection} busy={busy} onBusy={setBusy} reload={reload} close={() => setRemote('')} />}
      </Sheet>
      <Sheet
        open={!!item}
        onOpenChange={(open) => {
          if (!open) setSelected('');
        }}
      >
        {item && (
          <SheetContent title={item.name} description="Test a public page, then enable capabilities in Tools. The provider receives queries or URLs and may charge per request.">
            <ConnectionEditor key={item.id} item={item} reload={reload} close={() => setSelected('')} />
          </SheetContent>
        )}
      </Sheet>
    </Card>
  );
}
