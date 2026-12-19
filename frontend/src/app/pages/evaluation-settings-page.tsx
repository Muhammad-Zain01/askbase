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
      <div className="mx-auto w-full max-w-3xl space-y-5">
        <PageHeader title="Evaluation defaults" info="Choose models, scores and limits for new question sets and reports." />
        {settings.loading ? <Skeleton className="h-64" role="status" aria-label="Loading evaluation settings" /> : null}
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
