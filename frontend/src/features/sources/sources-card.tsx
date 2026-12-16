import {useState} from 'react';
import {Library, RefreshCw, Search, SearchX} from 'lucide-react';
import {useNavigate} from 'react-router';
import {DocumentSheet} from '@/features/documents/document-sheet';
import {useDocuments} from '@/features/documents/documents-context';
import {useOrgId} from '@/features/organizations/organization-context';
import {deleteWebsite} from '@/lib/api/sources';
import {pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Input} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {Tooltip} from '@/ui/tooltip';
import {DeleteSourceDialog} from './delete-source-dialog';
import {sourceList, sourceName, type SourceFilter, type SourceRow} from './source-list';
import {SourcesTable} from './sources-table';

/** The library: every document and website in the draft, with a toolbar to search and filter it. */
export function SourcesCard({onAdd}: {onAdd: () => void}) {
  const navigate = useNavigate();
  const orgId = useOrgId();
  const {documents, loading, error, refresh, removeDocument, websites} = useDocuments();
  const [openId, setOpenId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SourceRow | null>(null);
  const open = documents?.find((document) => document.id === openId) ?? null;
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<SourceFilter>('all');
  const {matches, counts} = sourceList(documents ?? [], websites.data ?? [], filter, search);
  const refreshAll = () => {
    refresh();
    websites.reload();
  };
  const issue = error || websites.error;
  const waiting = loading || websites.loading;

  return (
    <Card className="overflow-hidden">
      <CardHeader
        actions={
          <>
            {counts.all ? (
              <span role="status" className="mr-1 text-xs tabular-nums text-muted">
                {pluralize(matches.length, 'source')}
              </span>
            ) : null}
            <Tooltip label="Refresh">
              <Button variant="ghost" size="icon-sm" aria-label="Refresh sources" onClick={refreshAll} disabled={waiting}>
                <RefreshCw aria-hidden />
              </Button>
            </Tooltip>
          </>
        }
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {counts.all ? (
            <>
              <Segmented<SourceFilter>
                size="sm"
                aria-label="Source type"
                value={filter}
                onValueChange={setFilter}
                options={[
                  {value: 'all', label: <>All <span className="tabular-nums text-muted">{counts.all}</span></>},
                  {value: 'document', label: <>Documents <span className="tabular-nums text-muted">{counts.document}</span></>},
                  {value: 'website', label: <>Websites <span className="tabular-nums text-muted">{counts.website}</span></>},
                ]}
              />
              <Input
                leading={<Search aria-hidden />}
                aria-label="Search sources"
                placeholder="Search sources"
                className="h-7 w-full min-w-40 sm:w-56"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </>
          ) : (
            <h2 className="text-base font-semibold tracking-[-0.01em]">Sources</h2>
          )}
        </div>
      </CardHeader>
      {issue ? (
        <div className="p-(--pad)">
          <Alert tone="danger" title="Could not load sources" action={<Button size="sm" variant="outline" onClick={refreshAll}>Try again</Button>}>
            {issue}
          </Alert>
        </div>
      ) : null}
      {matches.length ? (
        <SourcesTable
          rows={matches}
          onDelete={setDeleteTarget}
          onOpen={(row) => {
            if (row.kind === 'website') void navigate(`/ingestion/sources/${row.value.id}`);
            else setOpenId(row.value.id);
          }}
        />
      ) : waiting && !issue ? (
        <div className="space-y-px p-(--pad)" aria-label="Loading sources" role="status">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : !issue && counts.all ? (
        <EmptyState icon={<SearchX aria-hidden />} title="No matching sources" description="Try another name, URL or source type.">
          <Button variant="outline" size="sm" onClick={() => { setFilter('all'); setSearch(''); }}>Clear filters</Button>
        </EmptyState>
      ) : !issue ? (
        <EmptyState icon={<Library aria-hidden />} title="No sources yet" description="Upload a PDF, Office, CSV, Markdown or text file, or add a website. Once indexed, it is ready to search in Chat.">
          <Button size="sm" variant="outline" onClick={onAdd}>Add your first source</Button>
        </EmptyState>
      ) : null}
      <DocumentSheet document={open} onClose={() => setOpenId(null)} />
      {deleteTarget ? (
        <DeleteSourceDialog
          kind={deleteTarget.kind}
          label={sourceName(deleteTarget)}
          onClose={() => setDeleteTarget(null)}
          onDelete={async () => {
            if (deleteTarget.kind === 'website') {
              await deleteWebsite(orgId, deleteTarget.value.id);
              refreshAll();
              toast.success('Website deleted');
            } else {
              await removeDocument(deleteTarget.value.id);
              toast.success('Document deleted', {description: deleteTarget.value.filename});
            }
          }}
        />
      ) : null}
    </Card>
  );
}
