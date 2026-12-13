import {useState} from 'react';
import {ListTodo, Plus} from 'lucide-react';
import {Link, useNavigate} from 'react-router';
import {useDocuments} from '@/features/documents/documents-context';
import {useIngestion} from '@/features/ingestion/ingestion-context';
import {UploadList} from '@/features/ingestion/upload-list';
import {useJobs} from '@/features/jobs/jobs-context';
import {AddSourceDrawer} from '@/features/sources/add-source-drawer';
import {SourcesCard} from '@/features/sources/sources-card';
import {addWebsites} from '@/lib/api/sources';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardHeader} from '@/ui/card';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {useOrgId} from '@/features/organizations/organization-context';

export function IngestionPage() {
  const orgId = useOrgId();
  const {items, summary, addFiles, retry, remove, clearFinished} = useIngestion();
  const {websites} = useDocuments();
  const {reload: reloadJobs} = useJobs();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);

  return (
    <ScrollPage>
      <PageHeader
        title="Ingestion"
        description="Manage the documents and websites in your draft knowledge base."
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
              void navigate(`/ingestion/sources/${source_ids[0]}`);
            }
          }
          addFiles(files);
        }}
      />
    </ScrollPage>
  );
}
