import {ApiKeysCard} from '@/features/assistant/api-keys-card';
import {BehaviourForm} from '@/features/assistant/behaviour-form';
import {PublishingCard} from '@/features/assistant/publishing-card';
import {useAssistant} from '@/features/assistant/use-assistant';
import {useOrgId} from '@/features/organizations/organization-context';
import {updateAssistant} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function AssistantPage() {
  const orgId = useOrgId();
  const assistant = useAssistant();
  const saved = assistant.data;

  const save = async (changes: Parameters<typeof updateAssistant>[1]) => {
    await updateAssistant(orgId, changes);
    assistant.reload();
  };

  return (
    <ScrollPage>
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader title="Assistant" description="Manage how your assistant answers visitors and where they can reach it." />
        {assistant.error ? (
          <Alert tone="danger" title="Could not load the assistant" action={<Button variant="outline" size="sm" onClick={assistant.reload}>Try again</Button>}>
            {assistant.error}
          </Alert>
        ) : null}
        {assistant.loading ? (
          <div className="space-y-6" role="status" aria-label="Loading assistant">
            <Skeleton className="h-40 rounded-lg" />
            <Skeleton className="h-56 rounded-lg" />
          </div>
        ) : null}
        {saved ? (
          <>
            <PublishingCard orgId={orgId} assistant={saved} onPublish={(published) => save({published})} />
            <BehaviourForm key={saved.updatedAt} saved={saved} onSave={save} />
            <ApiKeysCard />
          </>
        ) : null}
      </div>
    </ScrollPage>
  );
}
