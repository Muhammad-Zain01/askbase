import {EvaluationSettings} from '@/features/evaluations/evaluation-settings';
import {SectionNav} from '@/features/evaluations/section-nav';
import {useEvalSettings} from '@/features/evaluations/use-evaluation-data';
import {saveEvalSettings} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function EvaluationSettingsPage() {
  const settings = useEvalSettings();
  return (
    <ScrollPage>
      <SectionNav />
      <PageHeader title="Evaluation settings" description="The models that write and judge, which scores to measure, and the request limits. Every question set and report keeps the settings it was made with." />
      {settings.loading ? <Skeleton className="mx-auto h-64 max-w-2xl" /> : null}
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
            await saveEvalSettings(values);
            settings.reload();
          }}
        />
      ) : null}
    </ScrollPage>
  );
}
