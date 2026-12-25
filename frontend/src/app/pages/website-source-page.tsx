import {useState} from 'react';
import {Activity, CalendarDays, ExternalLink, Files, Globe, RotateCw, TextQuote, Trash2} from 'lucide-react';
import {useParams} from 'react-router';
import {useDocuments} from '@/features/documents/documents-context';
import {useJobs} from '@/features/jobs/jobs-context';
import {DeleteSourceDialog} from '@/features/sources/delete-source-dialog';
import {PAGE_STATUS, WEBSITE_MODE, WEBSITE_STATUS} from '@/features/sources/source-status';
import {WebsitePagePreview} from '@/features/sources/website-page-preview';
import {shortUrl} from '@/features/sources/website-url';
import {errorMessage} from '@/lib/api';
import {deleteWebsitePage, getWebsite, isWebsiteActive, retryWebsite, type WebsitePage} from '@/lib/api/sources';
import {cn} from '@/lib/cn';
import {formatDateTime} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Progress} from '@/ui/progress';
import {Skeleton} from '@/ui/skeleton';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {FactGrid, FactTile, Tile, TileHeader, TileTable} from '@/ui/tile';
import {toast} from '@/ui/toast';
import {Tooltip} from '@/ui/tooltip';
import {BackLink} from '../shell/back-link';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {useOrgId} from '@/features/organizations/organization-context';

export function WebsiteSourcePage() {
  const {sourceId = ''} = useParams();
  const orgId = useOrgId();
  const {websites, refresh} = useDocuments();
  const {reload: reloadJobs} = useJobs();
  const detail = useResource(
    sourceId,
    (signal) => getWebsite(orgId, sourceId, signal),
    (source) => (source && isWebsiteActive(source) ? 1200 : null),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<WebsitePage | null>(null);
  const [preview, setPreview] = useState<{id: string; trigger: HTMLButtonElement} | null>(null);
  const source = detail.data;
  const active = source && isWebsiteActive(source);
  const pages = source?.pages.filter((page) => page.status !== 'excluded') ?? [];
  const selectedPage = preview && pages.find((page) => page.id === preview.id);
  const canRetry = source && !active && (source.status === 'failed' || source.status === 'partial');

  const retry = async () => {
    setBusy(true);
    setError('');
    try {
      await retryWebsite(orgId, sourceId);
      detail.reload();
      websites.reload();
      reloadJobs();
      toast.success('Website retry requested');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollPage>
      <BackLink to="/knowledge">Knowledge</BackLink>
      <PageHeader
        title={source ? new URL(source.url).hostname : 'Website source'}
        description={source ? <>
          {WEBSITE_MODE[source.mode]} · <a href={source.url} target="_blank" rel="noreferrer" className="focus-ring rounded-sm text-link wrap-anywhere">{source.url}</a>
        </> : undefined}
        actions={
          canRetry ? (
            <Button variant="outline" loading={busy} onClick={() => void retry()}>
              <RotateCw aria-hidden /> Retry failed pages
            </Button>
          ) : null
        }
      />
      {detail.error || error ? (
        <Alert
          tone="danger"
          action={
            detail.error ? (
              <Button variant="outline" size="sm" onClick={detail.reload}>
                Try again
              </Button>
            ) : null
          }
        >
          {detail.error || error}
        </Alert>
      ) : null}
      {detail.loading ? <Skeleton className="h-29 rounded-xl" role="status" aria-label="Loading website" /> : null}
      {source ? (
        <>
          <FactGrid>
            <FactTile lead icon={<Files />} label="Pages indexed">
              {source.indexed_count} <span className="font-medium opacity-60">of {source.page_count}</span>
              {active ? <Progress label="Pages finished" className="mt-2 bg-white/20 [&>div]:bg-white" value={source.page_count ? source.finished_count / source.page_count * 100 : 0} /> : null}
            </FactTile>
            <FactTile icon={<TextQuote />} label="Passages">{pages.reduce((sum, page) => sum + page.chunks, 0).toLocaleString('en-US')}</FactTile>
            <FactTile icon={<Activity />} label="Status">
              <Badge tone={WEBSITE_STATUS[source.status].tone} dot className="tracking-normal">{WEBSITE_STATUS[source.status].label}</Badge>
            </FactTile>
            <FactTile icon={<CalendarDays />} label="Added"><span className="text-base">{formatDateTime(source.created_at)}</span></FactTile>
          </FactGrid>
          {source.truncated ? <Alert tone="warning">The crawl reached its {source.page_limit}-page limit.</Alert> : null}
          {source.error ? <Alert tone="warning">{source.error}</Alert> : null}
          <Tile>
            <TileHeader title="Pages" count={pages.length}
              actions={active ? <span role="status" className="text-xs tabular-nums text-muted">{source.finished_count} of {source.page_count} finished</span> : null} />
            {pages.length ? (
              <TileTable><Table stack aria-label="Pages">
                <TableHead>
                  <tr>
                    <TableHeaderCell>Page</TableHeaderCell>
                    <TableHeaderCell>Status</TableHeaderCell>
                    <TableHeaderCell className="text-right">Passages</TableHeaderCell>
                    <TableHeaderCell className="w-16" aria-label="Actions" />
                  </tr>
                </TableHead>
                <TableBody>
                  {pages.map((page) => {
                    const {label, tone} = PAGE_STATUS[page.status];
                    const url = page.resolved_url || page.url;
                    return (
                      <TableRow key={page.id} selected={page.id === selectedPage?.id} opens className="relative">
                        <TableCell className="w-full max-w-0">
                          <button
                            type="button"
                            className={cn(coversRow, 'block max-w-full cursor-pointer truncate text-left font-medium')}
                            title="View saved page content"
                            aria-haspopup="dialog"
                            onClick={(event) => setPreview({id: page.id, trigger: event.currentTarget})}
                          >
                            {page.title || shortUrl(url)}
                          </button>
                          {page.title ? <p className="truncate text-2xs text-muted" title={url}>{shortUrl(url)}</p> : null}
                          {page.error ? <p className="truncate text-xs text-danger" title={page.error}>{page.error}</p> : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge tone={tone} dot>
                            {label}
                          </Badge>
                        </TableCell>
                        <TableCell data-label="Passages" className="text-right tabular-nums">{page.chunks}</TableCell>
                        <TableCell>
                          <div className="relative flex items-center justify-end">
                            <Tooltip label="Open original page">
                              <a
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className={buttonVariants({variant: 'ghost', size: 'icon-sm'})}
                                aria-label={`Open original page ${url}`}
                              >
                                <ExternalLink aria-hidden />
                              </a>
                            </Tooltip>
                            <Tooltip label="Delete page">
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                disabled={!!active}
                                className="hover:text-danger"
                                aria-label={`Delete page ${url}`}
                                onClick={() => setDeleting(page)}
                              >
                                <Trash2 aria-hidden />
                              </Button>
                            </Tooltip>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table></TileTable>
            ) : (
              <EmptyState icon={<Globe aria-hidden />} title="No pages in this source" />
            )}
          </Tile>
          {preview && selectedPage ? (
            <WebsitePagePreview sourceId={sourceId} page={selectedPage} trigger={preview.trigger} onClose={() => setPreview(null)} />
          ) : null}
        </>
      ) : null}
      {deleting ? (
        <DeleteSourceDialog
          kind="page"
          label={deleting.title || deleting.url}
          onClose={() => setDeleting(null)}
          onDelete={async () => {
            await deleteWebsitePage(orgId, sourceId, deleting.id);
            detail.reload();
            websites.reload();
            refresh();
            toast.success('Page deleted');
          }}
        />
      ) : null}
    </ScrollPage>
  );
}
