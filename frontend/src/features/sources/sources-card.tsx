import {useState} from 'react';
import {Library, RefreshCw, Search, SearchX} from 'lucide-react';
import {useNavigate} from 'react-router';
import {DocumentSheet} from '@/features/documents/document-sheet';
import {useDocuments} from '@/features/documents/documents-context';
import {deleteWebsite} from '@/lib/api/sources';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {Input} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {DeleteSourceDialog} from './delete-source-dialog';
import {sourceList, sourceName, type SourceFilter, type SourceRow} from './source-list';
import {SourcesTable} from './sources-table';
import {useOrgId} from '@/features/organizations/organization-context';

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
    <Card className="@container overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-(--pad) py-5">
        {counts.all ? (
          <Segmented<SourceFilter> aria-label="Source type" value={filter} onValueChange={setFilter}
            className="w-full @2xl:w-auto [&>button]:grow @2xl:[&>button]:grow-0 max-[360px]:[&>button]:px-1"
            options={[
              {value: 'all', label: <>All sources <span className="tabular-nums">{counts.all}</span></>},
              {value: 'document', label: <>Documents <span className="hidden tabular-nums @sm:block">{counts.document}</span></>},
              {value: 'website', label: <>Websites <span className="hidden tabular-nums @sm:block">{counts.website}</span></>},
            ]} />
        ) : <h2 className="text-lg font-semibold tracking-tight">Sources</h2>}
        <div className="flex flex-auto items-center justify-end gap-2">
          {counts.all ? <Input leading={<Search aria-hidden />} aria-label="Search sources" placeholder="Search sources"
            className="min-w-44 flex-auto @2xl:max-w-64" type="search" value={search} onChange={event => setSearch(event.target.value)} /> : null}
          <Button variant="outline" size="icon" title="Refresh sources" aria-label="Refresh sources" onClick={refreshAll} disabled={waiting}>
            <RefreshCw aria-hidden />
          </Button>
        </div>
      </div>
      <div>
        <span role="status" className="sr-only">{matches.length} matching sources</span>
        {issue ? (
          <div className="p-(--pad)">
            <Alert
              tone="danger"
              title="Could not load sources"
              action={
                <Button size="sm" variant="outline" onClick={refreshAll}>
                  Try again
                </Button>
              }
            >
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
          <div className="space-y-2 p-(--pad)" aria-label="Loading sources" role="status">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : !issue && counts.all ? (
          <EmptyState icon={<SearchX aria-hidden />} title="No matching sources" description="Try another name, URL or source type.">
            <Button variant="outline" onClick={() => { setFilter('all'); setSearch(''); }}>Clear filters</Button>
          </EmptyState>
        ) : !issue ? (
          <EmptyState icon={<Library aria-hidden />} title="No sources yet" description="Upload a PDF, Markdown or text file, or add a website. Once indexed, it’s ready to search in Chat.">
            <Button variant="soft" onClick={onAdd}>Add your first source</Button>
          </EmptyState>
        ) : null}
      </div>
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
