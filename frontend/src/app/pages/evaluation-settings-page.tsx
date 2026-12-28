import {EvaluationSettings} from '@/features/evaluations/evaluation-settings';
import {useEvaluationModel} from '@/features/evaluations/use-evaluation-data';
import {useOrgId} from '@/features/organizations/organization-context';
import {saveEvaluationModel} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function EvaluationSettingsPage() {
  const orgId = useOrgId();
  const model = useEvaluationModel();
  return (
    <ScrollPage>
      <PageHeader title="Configuration" />
      {model.loading ? <Skeleton className="h-44 rounded-xl" role="status" aria-label="Loading configuration" /> : null}
      {model.error && !model.data ? (
        <Alert tone="danger" title="Could not load the configuration" action={<Button size="sm" variant="outline" onClick={model.reload}>Try again</Button>}>
          {model.error}
        </Alert>
      ) : null}
      {model.data ? (
        <EvaluationSettings
          // Starts over from the saved values after each save.
          key={JSON.stringify(model.data)}
          saved={model.data}
          onSave={async (choice) => {
            await saveEvaluationModel(orgId, choice);
            model.reload();
          }}
        />
      ) : null}
    </ScrollPage>
  );
}
