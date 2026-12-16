import {useState} from 'react';
import {Link} from 'react-router';
import {ApiKeysCard} from '@/features/assistant/api-keys-card';
import {BehaviourForm, type FormSection} from '@/features/assistant/behaviour-form';
import {DraftSummary} from '@/features/assistant/draft-summary';
import {PublishingCard} from '@/features/assistant/publishing-card';
import {useAssistant} from '@/features/assistant/use-assistant';
import {useOrgId} from '@/features/organizations/organization-context';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {updateAssistant, type Assistant, type AssistantChanges} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

type Section = FormSection | 'sharing' | 'api-keys';
const sections = [
  {value: 'sharing', label: 'Sharing'},
  {value: 'answers', label: 'Answers'},
  {value: 'visitors', label: 'Visitors'},
  {value: 'widget', label: 'Widget'},
  {value: 'api-keys', label: 'API keys'},
] satisfies {value: Section; label: string}[];

export function AssistantPage() {
  const {data, error, reload} = useAssistant();
  return (
    <ScrollPage>
      <div className="max-w-3xl space-y-5">
        {data ? (
          <AssistantSettings initial={data} />
        ) : (
          <>
            <PageHeader title="Assistant" />
            {error ? (
              <Alert
                tone="danger"
                title="Could not load the assistant"
                action={
                  <Button variant="outline" size="sm" onClick={reload}>
                    Try again
                  </Button>
                }
              >
                {error}
              </Alert>
            ) : (
              <Skeleton role="status" aria-label="Loading assistant" className="h-56 rounded-lg" />
            )}
          </>
        )}
      </div>
    </ScrollPage>
  );
}

function AssistantSettings({initial}: {initial: Assistant}) {
  const orgId = useOrgId();
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState<Section | null>(null);
  const live = saved.published && saved.liveRelease !== null;
  const status = live ? `Live · Release ${saved.liveRelease}` : 'Public access off';

  async function save(section: Section, changes: AssistantChanges) {
    setSaving(section);
    try {
      setSaved(await updateAssistant(orgId, changes));
    } finally {
      setSaving(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Assistant"
        description="Choose how your assistant answers and where people can use it."
        actions={
          <Link to="/assistant#sharing" className="focus-ring rounded-sm" aria-label={`${status}. Manage public access`}>
            <Badge dot tone={live ? 'success' : 'neutral'}>
              {status}
            </Badge>
          </Link>
        }
      />
      <SettingsTabs id="assistant" label="Assistant settings" items={sections}>
        {(section) => (
          <>
            {section === 'answers' && (
              <DraftSummary saved={saved} disabled={saving !== null}
                onPublished={liveRelease => setSaved(current => ({...current, liveRelease}))} />
            )}
            {/* Preserve each draft independently, including when publishing changes the assistant timestamp. */}
            {(['answers', 'visitors', 'widget'] as const).map((name) => (
              <div key={name} hidden={name !== section}>
                <BehaviourForm
                  section={name}
                  orgId={orgId}
                  saved={saved}
                  saving={saving === name}
                  disabled={saving !== null}
                  onSave={(changes) => save(name, changes)}
                />
              </div>
            ))}
            {section === 'sharing' && (
              <PublishingCard orgId={orgId} assistant={saved} disabled={saving !== null} onPublish={(published) => save('sharing', {published})} />
            )}
            {section === 'api-keys' && <ApiKeysCard />}
          </>
        )}
      </SettingsTabs>
    </>
  );
}
