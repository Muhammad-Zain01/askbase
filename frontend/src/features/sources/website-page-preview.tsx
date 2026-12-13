import {lazy, Suspense} from 'react';
import {ExternalLink, FileSearch} from 'lucide-react';
import {getWebsitePageContent, type WebsitePage} from '@/lib/api/sources';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {Tooltip} from '@/ui/tooltip';
import {useOrgId} from '@/features/organizations/organization-context';

const WebsitePageContent = lazy(() => import('./website-page-content'));

function LoadingContent() {
  return <Skeleton className="h-28" role="status" aria-label="Loading saved content" />;
}

/** The right-hand pane of the website screen: the saved content of the chosen page, as the last scrape stored it. */
export function WebsitePagePreview({sourceId, page}: {sourceId: string; page: WebsitePage | null}) {
  const orgId = useOrgId();
  const content = useResource(page ? `${sourceId}:${page.id}:${page.status}` : null, (signal) =>
    getWebsitePageContent(orgId, sourceId, page!.id, signal),
  );
  const url = page ? page.resolved_url || page.url : '';

  return (
    <Card className="flex min-h-64 flex-col overflow-hidden">
      <CardHeader
        title={page ? page.title || 'Page content' : 'Preview'}
        description={page ? <span className="block truncate font-mono">{url}</span> : 'Saved content from the last scrape'}
        actions={
          page ? (
            <Tooltip label="Open original page">
              <a href={url} target="_blank" rel="noreferrer" aria-label="Open original page" className={buttonVariants({variant: 'ghost', size: 'icon-sm'})}>
                <ExternalLink aria-hidden />
              </a>
            </Tooltip>
          ) : null
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-(--pad) lg:max-h-[calc(100dvh-16rem)]">
        {!page ? (
          <EmptyState icon={<FileSearch aria-hidden />} title="Select a page" description="Choose a page on the left to read its saved content." />
        ) : content.loading ? (
          <LoadingContent />
        ) : content.error ? (
          <Alert tone="danger" action={<Button variant="outline" size="sm" onClick={content.reload}>Try again</Button>}>
            {content.error}
          </Alert>
        ) : content.data ? (
          content.data.markdown ? (
            <Suspense fallback={<LoadingContent />}>
              <WebsitePageContent markdown={content.data.markdown} url={url} />
            </Suspense>
          ) : (
            <Alert tone="info">There is no saved content for this page yet.</Alert>
          )
        ) : null}
      </div>
    </Card>
  );
}
