import {useState, type ReactNode} from 'react';
import {ArrowLeft, ExternalLink, Globe, RotateCw, Trash2} from 'lucide-react';
import {Link, useParams} from 'react-router';
import {useDocuments} from '@/features/documents/documents-context';
import {useJobs} from '@/features/jobs/jobs-context';
import {DeleteSourceDialog} from '@/features/sources/delete-source-dialog';
import {PAGE_STATUS, WEBSITE_MODE, WEBSITE_STATUS} from '@/features/sources/source-status';
import {WebsitePagePreview} from '@/features/sources/website-page-preview';
import {errorMessage} from '@/lib/api';
import {deleteWebsitePage, getWebsite, isWebsiteActive, retryWebsite, type WebsitePage} from '@/lib/api/sources';
import {cn} from '@/lib/cn';
import {formatDateTime, pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {toast} from '@/ui/toast';
import {Tooltip} from '@/ui/tooltip';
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
  const [previewId, setPreviewId] = useState<string | null>(null);
  const source = detail.data;
  const active = source && isWebsiteActive(source);
  const pages = source?.pages.filter((page) => page.status !== 'excluded') ?? [];
  // The first page is shown until another is chosen, so the right pane is never empty when there is something to read.
  const shownId = previewId && pages.some((page) => page.id === previewId) ? previewId : (pages[0]?.id ?? null);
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
      <Link to="/ingestion" className={cn(buttonVariants({variant: 'ghost', size: 'sm'}), '-mb-2 -ml-2.5 w-fit')}>
        <ArrowLeft aria-hidden /> Sources
      </Link>
      <PageHeader
        title={source ? new URL(source.url).hostname : 'Website source'}
        description={source ? WEBSITE_MODE[source.mode] : undefined}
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
      {detail.loading ? <Skeleton className="h-16" role="status" aria-label="Loading website" /> : null}
      {source ? (
        <>
          <dl className="grid grid-cols-2 divide-x divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] sm:divide-y-0">
            <Stat label="URL" className="col-span-2 sm:col-span-1">
              <a href={source.url} target="_blank" rel="noreferrer" className="focus-ring block truncate rounded-sm font-mono text-xs underline decoration-fg/30 underline-offset-2 hover:decoration-fg" title={source.url}>
                {source.url}
              </a>
            </Stat>
            <Stat label="Status">
              <Badge tone={WEBSITE_STATUS[source.status].tone} dot>
                {WEBSITE_STATUS[source.status].label}
              </Badge>
            </Stat>
            <Stat label="Pages">
              <span className="tabular-nums">
                {source.indexed_count} indexed <span className="text-muted">of {source.page_count}</span>
              </span>
            </Stat>
            <Stat label="Added">
              <span className="tabular-nums">{formatDateTime(source.created_at)}</span>
            </Stat>
          </dl>
          {source.truncated ? <Alert tone="warning">The crawl reached its {source.page_limit}-page limit.</Alert> : null}
          {source.error ? <Alert tone="warning">{source.error}</Alert> : null}
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
            <Card className="overflow-hidden">
              <CardHeader
                title="Pages"
                actions={<span className="text-xs tabular-nums text-muted">{source.finished_count} of {pluralize(source.page_count, 'page')} finished</span>}
              />
              {pages.length ? (
                <Table aria-label="Pages">
                  <TableHead>
                    <tr>
                      <TableHeaderCell>Page</TableHeaderCell>
                      <TableHeaderCell>Status</TableHeaderCell>
                      <TableHeaderCell className="hidden text-right @md:table-cell">Passages</TableHeaderCell>
                      <TableHeaderCell className="w-16" aria-label="Actions" />
                    </tr>
                  </TableHead>
                  <TableBody>
                    {pages.map((page) => {
                      const {label, tone} = PAGE_STATUS[page.status];
                      const url = page.resolved_url || page.url;
                      return (
                        <TableRow key={page.id} selected={page.id === shownId} onClick={() => setPreviewId(page.id)}>
                          <TableCell className="w-full max-w-0">
                            <button
                              type="button"
                              className="focus-ring block max-w-full truncate rounded-sm text-left font-medium"
                              title="View saved page content"
                              aria-pressed={page.id === shownId}
                              onClick={(event) => {
                                event.stopPropagation();
                                setPreviewId(page.id);
                              }}
                            >
                              {page.title || url}
                            </button>
                            {page.title ? <p className="truncate font-mono text-2xs text-muted">{url}</p> : null}
                            {page.error ? <p className="truncate text-xs text-danger" title={page.error}>{page.error}</p> : null}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge tone={tone} dot>
                              {label}
                            </Badge>
                          </TableCell>
                          <TableCell className="hidden text-right tabular-nums @md:table-cell">{page.chunks}</TableCell>
                          <TableCell>
                            <div className="flex items-center justify-end">
                              <Tooltip label="Open original page">
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={buttonVariants({variant: 'ghost', size: 'icon-sm'})}
                                  aria-label={`Open original page ${url}`}
                                  onClick={(event) => event.stopPropagation()}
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
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    setDeleting(page);
                                  }}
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
                </Table>
              ) : (
                <EmptyState icon={<Globe aria-hidden />} title="No pages in this source" />
              )}
            </Card>
            <div className="lg:sticky lg:top-0">
              <WebsitePagePreview sourceId={sourceId} page={pages.find((page) => page.id === shownId) ?? null} />
            </div>
          </div>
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

/** One cell of the details strip: a small label over its value. */
function Stat({label, className, children}: {label: string; className?: string; children: ReactNode}) {
  return (
    <div className={cn('min-w-0 px-(--pad) py-2.5', className)}>
      <dt className="mb-1 text-xs text-muted">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}
