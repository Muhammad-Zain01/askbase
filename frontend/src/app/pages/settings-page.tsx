import {useState} from 'react';
import {ApiKeys} from '@/features/keys/api-keys';
import {McpAccess} from '@/features/keys/mcp-access';
import {useJobs} from '@/features/jobs/jobs-context';
import {useOrganizations} from '@/features/organizations/organization-context';
import {OrganizationNameForm} from '@/features/organizations/organization-name-form';
import {Integrations} from '@/features/settings/integrations';
import {Observability} from '@/features/settings/observability';
import {affectsIndex} from '@/features/settings/settings-form';
import {SettingsFormView} from '@/features/settings/settings-form-view';
import {useAppSettings} from '@/features/settings/use-app-settings';
import {getSetupOptions} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Tile, TileHeader} from '@/ui/tile';
import {Skeleton} from '@/ui/skeleton';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

type Section = 'organization' | 'provider' | 'indexing' | 'integrations' | 'mcp' | 'keys' | 'observability';
const sections = [
  {value: 'organization', label: 'Organization'},
  {value: 'provider', label: 'Model provider'},
  {value: 'indexing', label: 'Indexing'},
  {value: 'integrations', label: 'Integrations'},
  {value: 'mcp', label: 'MCP'},
  {value: 'keys', label: 'API keys'},
  {value: 'observability', label: 'Observability'},
] satisfies {value: Section; label: string}[];

export function SettingsPage() {
  const {current, rename} = useOrganizations();
  return (
    <ScrollPage>
      <PageHeader title="Settings" info="Manage preferences and connected services for your organization." />
      <SettingsTabs id="settings" label="Settings" items={sections}>
        {(section) => (
          <>
            {/* Keep unfinished edits local to their own form when switching tabs. */}
            <div hidden={section !== 'organization'}>
              <Tile>
                <TileHeader title="Organization" info="The name your team sees across AskBase." />
                <OrganizationNameForm key={current.name} initialName={current.name} submitLabel="Save" onSubmit={rename} />
              </Tile>
            </div>
            <ModelSettings key={current.id} section={section} />
            {section === 'integrations' && <Integrations />}
            {section === 'mcp' && <McpAccess key={`mcp-${current.id}`} />}
            {section === 'keys' && <ApiKeys key={`keys-${current.id}`} />}
            <div hidden={section !== 'observability'}>
              <Observability key={current.id} active={section === 'observability'} />
            </div>
          </>
        )}
      </SettingsTabs>
    </ScrollPage>
  );
}

function ModelSettings({section}: {section: Section}) {
  const options = useResource('setup-options', getSetupOptions);
  const {state, save, retry} = useAppSettings();
  const {reload: reloadJobs} = useJobs();
  const [saving, setSaving] = useState<Section | null>(null);
  const saveAndRefreshJobs: typeof save = async (changes) => {
    setSaving(section);
    try {
      const saved = await save(changes);
      if (affectsIndex(changes)) reloadJobs();
      return saved;
    } finally {
      setSaving(null);
    }
  };

  const setup = options.data;
  if (state.status === 'loaded' && setup) {
    return (['provider', 'indexing'] as const).map((name) => (
      <div key={name} hidden={section !== name}>
        <SettingsFormView section={name} active={section === name} saved={state.settings} options={setup} onSave={saveAndRefreshJobs}
          saving={saving === name} disabled={saving !== null} />
      </div>
    ));
  }
  if (section !== 'provider' && section !== 'indexing') return null;
  if (state.status === 'loading' || options.loading) return <Skeleton role="status" aria-label="Loading settings" className="h-56 rounded-xl" />;
  return (
    <Alert tone="danger" title="Could not load settings" action={
      <Button variant="outline" size="sm" onClick={state.status === 'error' ? retry : options.reload}>Try again</Button>
    }>
      {state.status === 'error' ? state.message : options.error}
    </Alert>
  );
}
