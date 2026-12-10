import {Link} from 'react-router';
import {getSetupOptions} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {useOrganizations} from '@/features/organizations/organization-context';
import {OrganizationNameForm} from '@/features/organizations/organization-name-form';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {useJobs} from '@/features/jobs/jobs-context';
import {affectsIndex} from '@/features/settings/settings-form';
import {SettingsFormView} from '@/features/settings/settings-form-view';
import {useAppSettings} from '@/features/settings/use-app-settings';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function SettingsPage() {
  const {current, rename} = useOrganizations();
  const options = useResource('setup-options', getSetupOptions);
  const {state, save, retry} = useAppSettings();
  const {reload: reloadJobs} = useJobs();
  // Changing how documents are indexed queues a job on the backend: show it on the Jobs page right away.
  const saveAndRefreshJobs: typeof save = async (changes) => {
    const saved = await save(changes);
    if (affectsIndex(changes)) reloadJobs();
    return saved;
  };

  return (
    <ScrollPage>
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="Settings" />
        <Card>
          <CardHeader title="Organization" />
          <CardContent><OrganizationNameForm key={current.name} initialName={current.name} submitLabel="Save organization name" onSubmit={rename} /></CardContent>
        </Card>

        {state.status === 'loading' || options.loading ? (
          <div className="space-y-6" role="status" aria-label="Loading settings">
            <Skeleton className="h-40 rounded-lg" />
            <Skeleton className="h-56 rounded-lg" />
          </div>
        ) : state.status === 'error' ? (
          <Alert
            tone="danger"
            title="Could not load settings"
            action={
              <Button variant="outline" size="sm" onClick={retry}>
                Try again
              </Button>
            }
          >
            {state.message}
          </Alert>
        ) : options.data ? (
          <SettingsFormView key={state.settings.updatedAt} saved={state.settings} options={options.data} onSave={saveAndRefreshJobs} />
        ) : <Alert tone="danger" action={<Button variant="outline" onClick={options.reload}>Try again</Button>}>{options.error}</Alert>}
        <Card>
          <CardHeader title="Documentation" description="Embed the assistant or connect to its API." />
          <CardContent><Link to="/settings/documentation" className="text-sm font-medium text-primary hover:underline">Open documentation</Link></CardContent>
        </Card>
      </div>
    </ScrollPage>
  );
}
