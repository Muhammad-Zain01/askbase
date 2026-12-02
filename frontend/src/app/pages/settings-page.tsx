import {SettingsFormView} from '@/features/settings/settings-form-view';
import {useAppSettings} from '@/features/settings/use-app-settings';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function SettingsPage() {
  const {state, save, retry} = useAppSettings();

  return (
    <ScrollPage>
      <div className="mx-auto max-w-2xl space-y-6">
        <PageHeader title="Settings" description="The answer model and how documents are split. Stored on the backend, so they apply in every browser." />

        {state.status === 'loading' ? (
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
        ) : (
          <SettingsFormView key={state.settings.updatedAt} saved={state.settings} onSave={save} />
        )}
      </div>
    </ScrollPage>
  );
}
