import {useState} from 'react';
import {ListTodo, Plus} from 'lucide-react';
import {Link, useNavigate} from 'react-router';
import {useDocuments} from '@/features/documents/documents-context';
import {useIngestion} from '@/features/ingestion/ingestion-context';
import {UploadList} from '@/features/ingestion/upload-list';
import {useJobs} from '@/features/jobs/jobs-context';
import {useIsAdmin, useOrgId} from '@/features/organizations/organization-context';
import {AddSourceDrawer} from '@/features/sources/add-source-drawer';
import {SourcesCard} from '@/features/sources/sources-card';
import {addWebsites} from '@/lib/api/sources';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardHeader} from '@/ui/card';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function KnowledgePage() {
  const orgId = useOrgId();
  const isAdmin = useIsAdmin();
  const {items, summary, addFiles, retry, remove, clearFinished} = useIngestion();
  const {websites} = useDocuments();
  const {reload: reloadJobs} = useJobs();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);

  return (
    <ScrollPage>
      <PageHeader
        title="Knowledge"
        description={
          <>
            Your sources stay indexed even when Draft chat retrieval is off.
            {isAdmin && (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                <Link className="text-fg underline" to="/tools">Draft retrieval in Tools</Link>
                <Link className="text-fg underline" to="/settings#indexing">Indexing settings</Link>
              </div>
            )}
          </>
        }
        actions={
          <>
            <Link to="/jobs" className={buttonVariants({variant: 'outline'})}>
              <ListTodo aria-hidden /> View jobs
            </Link>
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden /> Add source
            </Button>
          </>
        }
      />
      <SourcesCard onAdd={() => setAdding(true)} />
      {items.length ? (
        <Card className="@container overflow-hidden">
          <CardHeader
            title="Uploads"
            description="Files added in this visit"
            actions={
              items.length > summary.pending ? (
                <Button size="sm" variant="ghost" onClick={clearFinished}>
                  Clear finished
                </Button>
              ) : null
            }
          />
          <div aria-live="polite">
            <UploadList items={items} onRetry={retry} onRemove={remove} />
          </div>
        </Card>
      ) : null}
      <AddSourceDrawer
        open={adding}
        onClose={() => setAdding(false)}
        onAdd={async (files, urls) => {
          if (urls.length) {
            const {source_ids} = await addWebsites(orgId, urls);
            websites.reload();
            reloadJobs();
            toast.success('Website scrape queued');
            if (!files.length && source_ids.length === 1) {
              void navigate(`/knowledge/sources/${source_ids[0]}`);
            }
          }
          addFiles(files);
        }}
      />
    </ScrollPage>
  );
}
