import {Link} from 'react-router';
import {AppLogo} from '@/features/integrations/app-logo';
import {byCategory} from '@/features/integrations/apps';
import {ConnectDrawer} from '@/features/integrations/connect-drawer';
import {useOrgId} from '@/features/organizations/organization-context';
import {getTools} from '@/lib/api/tools';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';

/** The external applications the organization can connect. Their tools, and Custom APIs, are managed in Tools. */
export function Integrations() {
  const org = useOrgId();
  const {data, loading, error, reload} = useResource(org, (signal) => getTools(org, signal));
  return (
    <Card>
      <CardHeader
        title="Integrations"
        info="Connect an application once with its key, then choose its tools in Tools."
        actions={<Link className="text-link text-xs" to="/tools">Open Tools</Link>}
      />
      {loading && !data ? <p className="p-(--pad) text-xs" role="status">Loading integrations…</p> : null}
      {error ? (
        <Alert tone="danger" className="m-(--pad)" action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>}>{error}</Alert>
      ) : null}
      {data && byCategory().map(([category, apps]) => (
        <section key={category} aria-label={category} className="border-t border-border first-of-type:border-t-0">
          <h3 className="px-(--pad) pt-4 pb-1 text-xs font-medium text-muted">{category}</h3>
          <ul className="divide-y divide-border">
            {apps.map((app) => {
              const item = data.integrations.find(({id}) => id === app.id);
              if (!item) return null;
              const action = item.connected ? 'Manage' : 'Connect';
              return (
                <li key={app.id} className="flex items-center gap-3.5 px-(--pad) py-3.5">
                  <AppLogo app={app} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                      {app.name}
                      {item.connected && <Badge dot tone={item.verified ? 'success' : 'warning'}>{item.verified ? 'Connected' : 'Needs test'}</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-muted">{app.description}</p>
                  </div>
                  <ConnectDrawer item={item} reload={reload}>
                    <Button variant="outline" size="sm" aria-label={`${action} ${app.name}`}>{action}</Button>
                  </ConnectDrawer>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </Card>
  );
}
