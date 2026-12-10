import {lazy, Suspense} from 'react';
import {ExternalLink} from 'lucide-react';
import {getWebsitePageContent, type WebsitePage} from '@/lib/api/sources';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {useOrgId} from '@/features/organizations/organization-context';

const WebsitePageContent = lazy(() => import('./website-page-content'));

function LoadingContent() {
  return <Skeleton className="h-28" role="status" aria-label="Loading saved content" />;
}

export function WebsitePagePreview({sourceId, page, onClose}: {sourceId: string; page: WebsitePage | null; onClose: () => void}) {
  const orgId = useOrgId();
  const content = useResource(page ? `${sourceId}:${page.id}:${page.status}` : null, (signal) =>
    getWebsitePageContent(orgId, sourceId, page!.id, signal),
  );
  const url = page ? page.resolved_url || page.url : '';

  return (
    <Sheet
      open={page !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {page ? (
        <SheetContent
          title={page.title || 'Page content'}
          description="Saved content from the last scrape"
          className="w-[min(48rem,calc(100%-1rem))]"
        >
          <a href={url} target="_blank" rel="noreferrer" className="mb-5 inline-flex items-center gap-1.5 text-sm text-primary underline">
            Open original page <ExternalLink className="size-3.5" aria-hidden />
          </a>
          {content.loading ? <LoadingContent /> : null}
          {content.error ? (
            <Alert
              tone="danger"
              action={
                <Button variant="outline" size="sm" onClick={content.reload}>
                  Try again
                </Button>
              }
            >
              {content.error}
            </Alert>
          ) : content.data ? (
            content.data.markdown ? (
              <Suspense fallback={<LoadingContent />}>
                <WebsitePageContent markdown={content.data.markdown} url={url} />
              </Suspense>
            ) : (
              <Alert tone="info">There’s no saved content for this page yet.</Alert>
            )
          ) : null}
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
