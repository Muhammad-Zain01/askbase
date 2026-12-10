import {useState} from 'react';
import {Library, RefreshCw} from 'lucide-react';
import {useNavigate} from 'react-router';
import {DocumentSheet} from '@/features/documents/document-sheet';
import {useDocuments} from '@/features/documents/documents-context';
import {deleteWebsite} from '@/lib/api/sources';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {DeleteSourceDialog} from './delete-source-dialog';
import {SourcesTable, type SourceRow} from './sources-table';
import {useOrgId} from '@/features/organizations/organization-context';

const dateOf = (row: SourceRow) => (row.kind === 'document' ? row.value.createdAt : row.value.created_at);

export function SourcesCard({onAdd}: {onAdd: () => void}) {
  const navigate = useNavigate();
  const orgId = useOrgId();
  const {documents, loading, error, refresh, removeDocument, websites} = useDocuments();
  const [openId, setOpenId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SourceRow | null>(null);
  const open = documents?.find((document) => document.id === openId) ?? null;
  const rows: SourceRow[] = [
    ...(documents ?? []).filter((document) => !document.sourceId).map((value): SourceRow => ({kind: 'document', value})),
    ...(websites.data ?? []).map((value): SourceRow => ({kind: 'website', value})),
  ];
  rows.sort((left, right) => dateOf(right).localeCompare(dateOf(left)));
  const refreshAll = () => {
    refresh();
    websites.reload();
  };
  const issue = error || websites.error;
  const waiting = loading || websites.loading;

  return (
    <Card>
      <CardHeader
        title="Sources"
        actions={
          <Button variant="ghost" size="icon-sm" aria-label="Refresh sources" onClick={refreshAll} disabled={waiting}>
            <RefreshCw aria-hidden />
          </Button>
        }
      />
      <div className="mt-4 border-t border-border">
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
        {rows.length ? (
          <SourcesTable
            rows={rows}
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
        ) : !issue ? (
          <EmptyState icon={<Library aria-hidden />} title="No sources yet" description="Add a document or a website to make it searchable.">
            <Button onClick={onAdd}>Add source</Button>
          </EmptyState>
        ) : null}
      </div>
      <DocumentSheet document={open} onClose={() => setOpenId(null)} />
      {deleteTarget ? (
        <DeleteSourceDialog
          kind={deleteTarget.kind}
          label={deleteTarget.kind === 'website' ? deleteTarget.value.url : deleteTarget.value.filename}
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
