import {useSearchParams} from 'react-router';
import {ToolPage} from '@/features/tools/tool-page';
import {WebSearchEditor} from '@/features/tools/web-search-sections';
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
          <WebSearchEditor key={provider ?? ''} catalog={catalog} initialProvider={provider} reload={reload} />
        </>
      )}
    </ToolPage>
  );
}
