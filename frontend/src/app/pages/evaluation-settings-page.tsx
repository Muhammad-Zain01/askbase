import type {ReactNode} from 'react';
import {EvaluationSettings} from '@/features/evaluations/evaluation-settings';
import {ToolSettings} from '@/features/evaluations/tool-settings';
import {useEvaluationModel, useToolSettings} from '@/features/evaluations/use-evaluation-data';
import {useIsAdmin, useOrgId} from '@/features/organizations/organization-context';
import {saveEvaluationModel, saveToolSetting} from '@/lib/api/evaluations';
import type {Resource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function EvaluationSettingsPage() {
  const orgId = useOrgId();
  const isAdmin = useIsAdmin();
  const model = useEvaluationModel();
  const tools = useToolSettings();
  return (
    <ScrollPage>
      <PageHeader title="Configuration" />
      <Loaded resource={model} name="the model">
        {(saved) => (
          <EvaluationSettings
            // Starts over from the saved values after each save.
            key={JSON.stringify(saved)}
            saved={saved}
            editable={isAdmin}
            onSave={async (choice) => {
              await saveEvaluationModel(orgId, choice);
              model.reload();
            }}
          />
        )}
      </Loaded>
      <Loaded resource={tools} name="the tools">
        {(loaded) => <ToolSettings loaded={loaded} editable={isAdmin} onSave={(key, change) => saveToolSetting(orgId, key, change)} />}
      </Loaded>
    </ScrollPage>
  );
}

function Loaded<T>({resource, name, children}: {resource: Resource<T>; name: string; children: (data: T) => ReactNode}) {
  if (resource.data !== undefined) return children(resource.data);
  if (!resource.error) return <Skeleton className="h-44 rounded-xl" role="status" aria-label={`Loading ${name}`} />;
  return (
    <Alert tone="danger" title={`Could not load ${name}`} action={<Button size="sm" variant="outline" onClick={resource.reload}>Try again</Button>}>
      {resource.error}
    </Alert>
  );
}
