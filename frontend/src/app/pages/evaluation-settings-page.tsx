import {EvaluationSettings} from '@/features/evaluations/evaluation-settings';
import {useEvalSettings} from '@/features/evaluations/use-evaluation-data';
import {saveEvalSettings} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {useOrgId} from '@/features/organizations/organization-context';

export function EvaluationSettingsPage() {
  const orgId = useOrgId();
  const settings = useEvalSettings();
  return (
    <ScrollPage>
      <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title="Evaluation settings" info="These settings apply to new work only. Question sets and reports you already have keep the settings they were made with." />
      {settings.loading ? <Skeleton className="h-64" /> : null}
      {settings.error && !settings.data ? (
        <Alert
          tone="danger"
          title="Could not load the evaluation settings"
          action={
            <Button size="sm" variant="outline" onClick={settings.reload}>
              Try again
            </Button>
          }
        >
          {settings.error}
        </Alert>
      ) : null}
      {settings.data ? (
        <EvaluationSettings
          // Starts over from the saved values after each save.
          key={JSON.stringify(settings.data)}
          saved={settings.data}
          onSave={async (values) => {
            await saveEvalSettings(orgId, values);
            settings.reload();
          }}
        />
      ) : null}
      </div>
    </ScrollPage>
  );
}
