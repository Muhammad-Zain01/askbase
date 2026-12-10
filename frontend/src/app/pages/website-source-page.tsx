import {useState} from 'react';
import {ArrowLeft, ExternalLink, Globe, RotateCw, Trash2} from 'lucide-react';
import {Link, useParams} from 'react-router';
import {useDocuments} from '@/features/documents/documents-context';
import {useJobs} from '@/features/jobs/jobs-context';
import {DeleteSourceDialog} from '@/features/sources/delete-source-dialog';
import {PAGE_STATUS, WEBSITE_MODE, WEBSITE_STATUS} from '@/features/sources/source-status';
import {WebsitePagePreview} from '@/features/sources/website-page-preview';
import {errorMessage} from '@/lib/api';
import {deleteWebsitePage, getWebsite, isWebsiteActive, retryWebsite, type WebsitePage} from '@/lib/api/sources';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {toast} from '@/ui/toast';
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
      <Link to="/ingestion" className="focus-ring -mb-2 inline-flex w-fit items-center gap-1 rounded-sm text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> Sources
      </Link>
      <PageHeader
        title={source ? new URL(source.url).hostname : 'Website source'}
        description={
          source ? (
            <a href={source.url} target="_blank" rel="noreferrer" className="break-all text-primary underline">
              {source.url}
            </a>
          ) : undefined
        }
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
      {detail.loading ? <Skeleton className="h-32" /> : null}
      {source ? (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm" role="status">
            <Badge tone={WEBSITE_STATUS[source.status].tone} dot>
              {WEBSITE_STATUS[source.status].label}
            </Badge>
            <span className="text-muted">{WEBSITE_MODE[source.mode]}</span>
            <span>
              {source.indexed_count} indexed · {source.finished_count} of {pluralize(source.page_count, 'page')} finished
            </span>
          </div>
          {source.truncated ? <Alert tone="warning">The crawl reached its {source.page_limit}-page limit.</Alert> : null}
          {source.error ? <Alert tone="warning">{source.error}</Alert> : null}
          <Card>
            <CardHeader title="Pages" />
            <div className="mt-4 border-t border-border">
              {pages.length ? (
                <Table>
                  <TableHead>
                    <tr>
                      <TableHeaderCell>Page</TableHeaderCell>
                      <TableHeaderCell>Status</TableHeaderCell>
                      <TableHeaderCell className="hidden sm:table-cell">Passages</TableHeaderCell>
                      <TableHeaderCell aria-label="Actions" />
                    </tr>
                  </TableHead>
                  <TableBody>
                    {pages.map((page) => {
                      const {label, tone} = PAGE_STATUS[page.status];
                      const url = page.resolved_url || page.url;
                      return (
                        <TableRow key={page.id}>
                          <TableCell className="w-full max-w-0 py-2">
                            <button
                              type="button"
                              className="focus-ring block max-w-full truncate rounded-sm text-left font-medium hover:underline"
                              title="View saved page content"
                              onClick={() => setPreviewId(page.id)}
                            >
                              {page.title || url}
                            </button>
                            {page.title ? <p className="truncate text-xs text-muted">{url}</p> : null}
                            {page.error ? <p className="mt-1 break-words text-xs text-danger">{page.error}</p> : null}
                          </TableCell>
                          <TableCell>
                            <Badge tone={tone} dot>
                              {label}
                            </Badge>
                          </TableCell>
                          <TableCell className="hidden tabular-nums sm:table-cell">{page.chunks}</TableCell>
                          <TableCell>
                            <div className="flex items-center justify-end gap-1">
                              <a
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="focus-ring rounded-sm p-1 text-muted hover:text-fg"
                                aria-label={`Open original page ${url}`}
                                title="Open original page"
                              >
                                <ExternalLink className="size-3.5" aria-hidden />
                              </a>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                disabled={!!active}
                                className="hover:text-danger"
                                aria-label={`Delete page ${url}`}
                                title="Delete page"
                                onClick={() => setDeleting(page)}
                              >
                                <Trash2 aria-hidden />
                              </Button>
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
            </div>
          </Card>
        </>
      ) : null}
      <WebsitePagePreview sourceId={sourceId} page={pages.find((page) => page.id === previewId) ?? null} onClose={() => setPreviewId(null)} />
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
