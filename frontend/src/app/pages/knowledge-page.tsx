import {useState} from 'react';
import {ListTodo, Plus, Settings2} from 'lucide-react';
import {Link, useNavigate} from 'react-router';
import {useDocuments} from '@/features/documents/documents-context';
import {FILE_RULES_SUMMARY} from '@/features/ingestion/file-rules';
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
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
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
        info={
          <dl className="space-y-3">
            <div>
              <dt className="font-semibold">Indexed sources</dt>
              <dd>Once a source is indexed, it’s ready to search.</dd>
            </div>
            <div>
              <dt className="font-semibold">Draft chat retrieval</dt>
              <dd>The assistant can search these sources while you test. Turning retrieval off keeps your files and index.</dd>
            </div>
            <div>
              <dt className="font-semibold">Supported files</dt>
              <dd>{FILE_RULES_SUMMARY}. PDFs need selectable text and can have up to 100 pages.</dd>
            </div>
          </dl>
        }
        actions={
          <>
            {isAdmin && (
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="Knowledge settings"><Settings2 aria-hidden /></Button>
                </MenuTrigger>
                <MenuContent>
                  <MenuItem asChild><Link to="/tools">Draft retrieval in Tools</Link></MenuItem>
                  <MenuItem asChild><Link to="/settings#indexing">Indexing settings</Link></MenuItem>
                </MenuContent>
              </Menu>
            )}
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
            info="Files added in this visit."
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
