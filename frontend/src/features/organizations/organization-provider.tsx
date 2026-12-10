import {useCallback, useEffect, useMemo, useState, type ReactNode} from 'react';
import {createOrganization, listOrganizations, renameOrganization, type Organization} from '@/lib/api';
import type {OrganizationSetup} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {chooseOrganization, STORAGE_KEY} from './current-organization';
import {OrganizationContext} from './organization-context';
import {SetupWizard} from './setup-wizard';

/**
 * Loads the organizations and decides which one is open. Everything below it is for that one organization: it is
 * rendered with the organization's id as its key, so switching starts every screen fresh and nothing from the previous
 * organization stays on screen. With no organizations it opens the organization setup wizard.
 */
export function OrganizationProvider({children}: {children: ReactNode}) {
  const resource = useResource('organizations', listOrganizations);
  const [selectedId, setSelectedId] = useState(() => window.localStorage.getItem(STORAGE_KEY));
  const [created, setCreated] = useState<Organization | null>(null);
  const organizations = useMemo(() => {
    const loaded = resource.data;
    if (!loaded || !created || loaded.some((org) => org.id === created.id)) return loaded;
    return [...loaded, created];
  }, [resource.data, created]);
  const {reload} = resource;
  const current = organizations ? chooseOrganization(organizations, selectedId) : null;

  useEffect(() => {
    if (current) window.localStorage.setItem(STORAGE_KEY, current.id);
  }, [current]);

  const create = useCallback(
    async (setup: OrganizationSetup) => {
      const organization = await createOrganization(setup);
      setCreated(organization);
      setSelectedId(organization.id);
      reload();
    },
    [reload],
  );
  const rename = useCallback(
    async (name: string) => {
      if (!current) return;
      await renameOrganization(current.id, name);
      reload();
    },
    [current, reload],
  );
  const value = useMemo(() => (organizations && current ? {organizations, current, select: setSelectedId, create, rename} : null), [organizations, current, create, rename]);

  if (value) return <OrganizationContext.Provider value={value}><div key={value.current.id} className="h-full">{children}</div></OrganizationContext.Provider>;

  if (organizations) return <main className="grid min-h-full place-items-center p-4"><SetupWizard onComplete={create} /></main>;

  return (
    <main className="grid h-full place-items-center bg-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader title="Opening workspace" />
        <CardContent>
          {resource.loading ? <p role="status" className="text-muted">Loading organizations…</p> : null}
          {resource.error ? (
            <div className="space-y-2">
              <Alert tone="danger">{resource.error}</Alert>
              <Button variant="outline" onClick={reload}>Try again</Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </main>
  );
}
