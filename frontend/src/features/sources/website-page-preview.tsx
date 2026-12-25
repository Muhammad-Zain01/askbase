import {lazy, Suspense, useState} from 'react';
import {ExternalLink, Maximize2, Minimize2} from 'lucide-react';
import {useOrgId} from '@/features/organizations/organization-context';
import {getWebsitePageContent, type WebsitePage} from '@/lib/api/sources';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {Tooltip} from '@/ui/tooltip';
import {shortUrl} from './website-url';

const WebsitePageContent = lazy(() => import('./website-page-content'));

function LoadingContent() {
  return <Skeleton className="h-28" role="status" aria-label="Loading saved content" />;
}

interface PreviewProps {
  sourceId: string;
  page: WebsitePage;
  trigger: Pick<HTMLButtonElement, 'focus'>;
  onClose: () => void;
}

export function WebsitePagePreview({sourceId, page, trigger, onClose}: PreviewProps) {
  const orgId = useOrgId();
  const [expanded, setExpanded] = useState(false);
  const content = useResource(`${orgId}:${sourceId}:${page.id}:${page.status}`, (signal) =>
    getWebsitePageContent(orgId, sourceId, page.id, signal),
  );
  const url = page.resolved_url || page.url;

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent
        title={page.title || 'Page content'}
        description={<span className="block truncate" title={url}>{shortUrl(url)}</span>}
        className={expanded ? 'w-full' : 'w-168'}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.focus({preventScroll: true});
        }}
        actions={
          <>
            <Tooltip label="Open original page">
              <a href={url} target="_blank" rel="noreferrer" aria-label="Open original page" className={buttonVariants({variant: 'ghost', size: 'icon-sm'})}>
                <ExternalLink aria-hidden />
              </a>
            </Tooltip>
            <Button variant="ghost" size="sm" className="max-[42rem]:hidden" onClick={() => setExpanded(!expanded)}>
              {expanded ? <><Minimize2 aria-hidden /> Return to drawer</> : <><Maximize2 aria-hidden /> Full page</>}
            </Button>
          </>
        }
      >
        <div className={expanded ? 'mx-auto max-w-3xl py-4' : undefined}>
          {content.loading ? (
            <LoadingContent />
          ) : content.error ? (
            <Alert tone="danger" action={<Button variant="outline" size="sm" onClick={content.reload}>Try again</Button>}>
              {content.error}
            </Alert>
          ) : content.data?.markdown ? (
            <Suspense fallback={<LoadingContent />}>
              <WebsitePageContent markdown={content.data.markdown} url={url} />
            </Suspense>
          ) : (
            <Alert tone="info">There is no saved content for this page yet.</Alert>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
