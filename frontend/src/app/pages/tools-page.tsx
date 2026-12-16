import {Plus, SlidersHorizontal} from 'lucide-react';
import {useState} from 'react';
import {Link, useSearchParams} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {AddToolDrawer} from '@/features/tools/add-tool-drawer';
import {DocumentToolDrawer} from '@/features/tools/document-tool-drawer';
import {webAssignments} from '@/features/tools/web-tools';
import {ToolsTable} from '@/features/tools/tools-table';
import {disableDocuments, getDocumentTools, type DocumentToolId} from '@/lib/api/document-tools';
import {getTools, updateTools, type Policy} from '@/lib/api/tools';
import {errorMessage} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger} from '@/ui/dialog';
import {Sheet, SheetTrigger} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function ToolsPage() {
  const org = useOrgId();
  const {data, error, loading, reload} = useResource(org, (signal) => getTools(org, signal));
  const documents = useResource(org, (signal) => getDocumentTools(org, signal));
  const [params, setParams] = useSearchParams();
  const initialProvider = params.get('integration') ?? '';
  const [panel, setPanel] = useState<'add' | 'configure' | 'remove' | 'activity' | null>(initialProvider ? 'configure' : null);
  // Which document tool a drawer or dialog is about. Null means the panel is about web search.
  const [documentId, setDocumentId] = useState<DocumentToolId | null>(null);
  const documentTool = documents.data?.find((item) => item.id === documentId);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  function closePanel() {
    setPanel(null);
    setDocumentId(null);
    if (initialProvider) setParams({}, {replace: true});
  }

  function show(next: typeof panel, id: DocumentToolId | null = null) {
    if (busy) return;
    setFailure('');
    setDocumentId(id);
    if (next) setPanel(next);
    else closePanel();
  }

  async function save(change: Partial<Policy>, message: string) {
    setFailure('');
    setBusy(true);
    try {
      await updateTools(org, change);
      closePanel();
      reload();
      toast.success(message);
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeDocuments(id: DocumentToolId, name: string) {
    setFailure('');
    setBusy(true);
    try {
      await disableDocuments(org, id);
      closePanel();
      documents.reload();
      toast.success(`${name} removed`);
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollPage>
      <PageHeader
        title="Tools"
        description="Manage the tools your assistant can use."
        actions={
          data && (
            <>
              <Dialog open={panel === 'activity'} onOpenChange={(open) => show(open ? 'activity' : null)}>
                <DialogTrigger asChild>
                  <Button variant="outline">
                    <SlidersHorizontal aria-hidden />
                    Activity settings
                  </Button>
                </DialogTrigger>
                <DialogContent closeDisabled={busy}>
                  <DialogTitle>Activity in chat</DialogTitle>
                  <DialogDescription>
                    Choose who sees tool activity. Manage visitor citations in{' '}
                    <Link to="/assistant#visitors" className="text-fg underline">
                      Assistant
                    </Link>
                    .
                  </DialogDescription>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      void save(
                        {workspace_activity: form.has('workspace_activity'), visitor_activity: form.has('visitor_activity')},
                        'Activity settings saved',
                      );
                    }}
                  >
                    <div className="my-4 space-y-3">
                      {(['workspace_activity', 'visitor_activity'] as const).map((field) => (
                        <label key={field} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" className="accent-primary" name={field} defaultChecked={data[field]} disabled={busy} />
                          {field === 'workspace_activity' ? 'Show tool activity in workspace chat' : 'Show tool activity to visitors'}
                        </label>
                      ))}
                    </div>
                    {failure && <Alert tone="danger">{failure}</Alert>}
                    <DialogFooter>
                      <DialogClose asChild>
                        <Button variant="outline" disabled={busy}>
                          Cancel
                        </Button>
                      </DialogClose>
                      <Button type="submit" loading={busy}>
                        Save changes
                      </Button>
                    </DialogFooter>
                  </form>
                </DialogContent>
              </Dialog>
              <Sheet open={panel === 'add' || panel === 'configure'} onOpenChange={(open) => show(open ? 'add' : null)}>
                <SheetTrigger asChild>
                  <Button>
                    <Plus aria-hidden />
                    Add tool
                  </Button>
                </SheetTrigger>
                {(panel === 'add' || panel === 'configure') && documentTool && (
                  <DocumentToolDrawer
                    key={documentTool.id}
                    tool={documentTool}
                    busy={busy}
                    onBusy={setBusy}
                    onBack={panel === 'add' ? () => show('add') : undefined}
                    onChanged={documents.reload}
                    onClose={closePanel}
                  />
                )}
                {(panel === 'add' || panel === 'configure') && !documentTool && (
                  <AddToolDrawer
                    catalog={data}
                    documents={documents.data}
                    onSelectDocument={(id) => show('add', id)}
                    configuring={panel === 'configure'}
                    initialProvider={initialProvider}
                    reload={reload}
                    onBusy={setBusy}
                    busy={busy}
                    error={failure}
                    onSave={(changes) => void save(changes, 'Web search saved')}
                  />
                )}
              </Sheet>
            </>
          )
        }
      />
      {error && (
        <Alert
          tone="danger"
          title="Could not load tools"
          action={
            <Button variant="outline" size="sm" onClick={reload}>
              Try again
            </Button>
          }
        >
          {error}
        </Alert>
      )}
      {documents.error && (
        <Alert
          tone="danger"
          title="Could not load Notion and Google Drive"
          className="mb-4"
          action={
            <Button variant="outline" size="sm" onClick={documents.reload}>
              Try again
            </Button>
          }
        >
          {documents.error}
        </Alert>
      )}
      {loading && <Skeleton role="status" aria-label="Loading tools" className="h-28 rounded-lg" />}
      {data && (
        <ToolsTable
          catalog={data}
          documents={documents.data}
          onConfigure={() => show('configure')}
          onRemove={() => show('remove')}
          onConfigureDocument={(tool) => show('configure', tool.id)}
          onRemoveDocument={(tool) => show('remove', tool.id)}
        />
      )}
      {data && (
        <Dialog
          open={panel === 'remove'}
          onOpenChange={(open) => {
            if (!open) show(null);
          }}
        >
          <DialogContent closeDisabled={busy}>
            <DialogTitle>Remove {documentTool?.name ?? 'web search'}?</DialogTitle>
            <DialogDescription>
              {documentTool
                ? `Draft chat can no longer search ${documentTool.name}. The saved key stays in place, so you can turn it on again from Add tool.`
                : `This turns off all web capabilities in draft chat${data.scraper ? ' and disables provider-assisted single-page imports' : ''}. Your connections and indexed pages stay in place.`}
            </DialogDescription>
            {failure && (
              <Alert tone="danger" className="mt-4">
                {failure}
              </Alert>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="outline" disabled={busy}>
                  Cancel
                </Button>
              </DialogClose>
              <Button variant="destructive" loading={busy} onClick={() => void (documentTool ? removeDocuments(documentTool.id, documentTool.name) : save(webAssignments('', []), 'Web search removed'))}>
                Remove tool
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </ScrollPage>
  );
}
