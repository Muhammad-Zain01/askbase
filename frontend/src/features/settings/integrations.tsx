import {Link} from 'react-router';
import {AppLogo} from '@/features/integrations/app-logo';
import {appStatus, byCategory} from '@/features/integrations/apps';
import {ConnectDrawer} from '@/features/integrations/connect-drawer';
import {useOrgId} from '@/features/organizations/organization-context';
import {getTools} from '@/lib/api/tools';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Tile, TileHeader, TileList, TileRow} from '@/ui/tile';

/** The external applications the organization can connect. Their tools, and Custom APIs, are managed in Tools. */
export function Integrations() {
  const org = useOrgId();
  const {data, loading, error, reload} = useResource(org, (signal) => getTools(org, signal));
  return (
    <Tile>
      <TileHeader
        title="Integrations"
        info="Connect an application once with its key, then choose its tools in Tools."
        actions={<Link className="text-link text-xs" to="/tools">Open Tools</Link>}
      />
      {loading && !data ? <p className="text-xs" role="status">Loading integrations…</p> : null}
      {error ? (
        <Alert tone="danger" action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>}>{error}</Alert>
      ) : null}
      {data && byCategory().map(([category, apps]) => (
        <section key={category} aria-label={category} className="mt-4 first-of-type:mt-1">
          <h3 className="text-xs font-medium text-muted">{category}</h3>
          <TileList className="mb-0">
            {apps.map((app) => {
              const status = appStatus(data, app);
              const action = status ? 'Manage' : 'Connect';
              return (
                <TileRow key={app.id}>
                  <AppLogo app={app} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                      {app.name}
                      {status && <Badge dot tone={status.tone}>{status.label}</Badge>}
                    </div>
                    <p className="text-xs text-muted">{app.description}</p>
                  </div>
                  <ConnectDrawer app={app} catalog={data} reload={reload}>
                    <Button variant="outline" size="sm" aria-label={`${action} ${app.name}`}>{action}</Button>
                  </ConnectDrawer>
                </TileRow>
              );
            })}
          </TileList>
        </section>
      ))}
    </Tile>
  );
}
