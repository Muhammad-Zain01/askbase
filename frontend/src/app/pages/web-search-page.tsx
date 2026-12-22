import {useSearchParams} from 'react-router';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {WebTest} from '@/features/tools/built-in-tests';
import {ModelInstructions} from '@/features/tools/model-instructions';
import {ToolPage} from '@/features/tools/tool-page';
import {WebSearchEditor} from '@/features/tools/web-search-sections';
import {capabilities} from '@/features/tools/web-tools';
import {Card, CardHeader} from '@/ui/card';
import {PageHeader} from '../shell/page-header';

/** `/tools/web-search`: the web integration, its capabilities and limits. `?integration=` chooses the provider. */
export function WebSearchPage() {
  const [params] = useSearchParams();
  const provider = params.get('integration') ?? undefined;
  return (
    <ToolPage>
      {(catalog, reload) => (
        <>
          <PageHeader title="Web search" info="Search the web, read pages and research topics in Draft chat, and in the versions you choose it for." />
          <SettingsTabs id="web" label="Tool sections" items={[{value: 'setup', label: 'Setup'}, {value: 'test', label: 'Test'}, {value: 'instructions', label: 'Model instructions'}]}>
            {(section) => (
              <>
                <div hidden={section !== 'setup'}>
                  <WebSearchEditor key={provider ?? ''} catalog={catalog} initialProvider={provider} reload={reload} />
                </div>
                <div hidden={section !== 'test'}><WebTest catalog={catalog} /></div>
                <div hidden={section !== 'instructions'}>
                  <Card>
                    <CardHeader title="Model instructions" description="Give each web capability its own guidance. This applies across providers and only in chat." />
                    <div className="divide-y divide-border px-(--pad)">
                      {capabilities.map(({id, name, detail}) => (
                        <div key={id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                          <span>{name}</span>
                          <ModelInstructions name={'web.' + id} label={name} saved={catalog.instructions?.['web.' + id]}
                            description={catalog.descriptions?.['web.' + id] ?? detail} reload={reload} />
                        </div>
                      ))}
                    </div>
                  </Card>
                </div>
              </>
            )}
          </SettingsTabs>
        </>
      )}
    </ToolPage>
  );
}
