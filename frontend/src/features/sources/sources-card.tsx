import {useState} from 'react';
import {Library, RefreshCw, SearchX} from 'lucide-react';
import {useNavigate} from 'react-router';
import {DocumentSheet} from '@/features/documents/document-sheet';
import {useDocuments} from '@/features/documents/documents-context';
import {useOrgId} from '@/features/organizations/organization-context';
import {deleteWebsite} from '@/lib/api/sources';
import {pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {EmptyState} from '@/ui/empty-state';
import {SearchInput} from '@/ui/search-input';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {Tile, TileTable, TileToolbar} from '@/ui/tile';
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
    <Tile>
      <TileToolbar>
        {counts.all ? (
          <>
            <Segmented<SourceFilter>
              size="sm"
              aria-label="Source type"
              className="max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1"
              value={filter}
              onValueChange={setFilter}
              options={[
                {value: 'all', label: 'All', count: counts.all},
                {value: 'document', label: 'Documents', count: counts.document},
                {value: 'website', label: 'Websites', count: counts.website},
              ]}
            />
            <SearchInput label="Search sources" className="ml-auto" value={search} onChange={setSearch} />
            <span role="status" className="sr-only">{pluralize(matches.length, 'source')}</span>
          </>
        ) : (
          <h2 className="mr-auto text-base font-semibold tracking-tight">Sources</h2>
        )}
        <Tooltip label="Refresh">
          <Button variant="outline" size="icon" className="max-sm:ml-auto" aria-label="Refresh sources" onClick={refreshAll} disabled={waiting}>
            <RefreshCw aria-hidden />
          </Button>
        </Tooltip>
      </TileToolbar>
      {issue ? (
        <Alert tone="danger" className="mt-3" title="Could not load sources" action={<Button size="sm" variant="outline" onClick={refreshAll}>Try again</Button>}>
          {issue}
        </Alert>
      ) : null}
      {matches.length ? (
        <TileTable>
          <SourcesTable
            rows={matches}
            onDelete={setDeleteTarget}
            onOpen={(row) => {
              if (row.kind === 'website') void navigate(`/knowledge/sources/${row.value.id}`);
              else setOpenId(row.value.id);
            }}
          />
        </TileTable>
      ) : waiting && !issue ? (
        <div className="space-y-2.5 pt-3" aria-label="Loading sources" role="status">
          <Skeleton className="h-12 rounded-lg" />
          <Skeleton className="h-12 rounded-lg" />
          <Skeleton className="h-12 rounded-lg" />
        </div>
      ) : !issue && counts.all ? (
        <EmptyState icon={<SearchX aria-hidden />} title="No matching sources" description="Try another name, URL or source type.">
          <Button variant="outline" size="sm" onClick={() => { setFilter('all'); setSearch(''); }}>Clear filters</Button>
        </EmptyState>
      ) : !issue ? (
        <EmptyState icon={<Library aria-hidden />} title="No sources yet" description="Upload files or add a website to make its text searchable in your draft.">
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
    </Tile>
  );
}
