import {Plus, SlidersHorizontal} from 'lucide-react';
import {useState} from 'react';
import {Link, useSearchParams} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {AddToolDrawer} from '@/features/tools/add-tool-drawer';
import {webAssignments} from '@/features/tools/web-tools';
import {ToolsTable} from '@/features/tools/tools-table';
import {ConnectorDrawer} from '@/features/tools/connector-drawer';
import {getTools, updateTools, switchTool, type Connector, type Policy} from '@/lib/api/tools';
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
  const {data, error, loading, refreshing, reload} = useResource(org, (signal) => getTools(org, signal));
  const [params, setParams] = useSearchParams();
  const initialProvider = params.get('integration') ?? '';
  const [panel, setPanel] = useState<'add' | 'configure' | 'remove' | 'activity' | null>(initialProvider ? 'configure' : null);
  const [managed, setManaged] = useState('');
  const connection = data?.connectors.find((item) => item.id === managed);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const blocked = busy || refreshing || !!error;

  function closePanel() {
    setPanel(null);
    setManaged('');
    if (initialProvider) setParams({}, {replace: true});
  }

  function show(next: typeof panel) {
    if (busy) return;
    setFailure('');
    if (next) setPanel(next);
    else closePanel();
  }

  async function toggle(name: string, enabled: boolean, item?: Connector) {
    if (blocked) return;
    setBusy(true);
    setFailure('');
    try {
      await switchTool(org, name, enabled, item);
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      reload();
      setBusy(false);
    }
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

  return (
    <ScrollPage>
      <PageHeader
        title="Tools"
        description="Switch tools on or off for draft chat. Published answers and evaluations always use indexed knowledge."
        actions={
          data && (
            <>
              <Dialog open={panel === 'activity'} onOpenChange={(open) => show(open ? 'activity' : null)}>
                <DialogTrigger asChild>
                  <Button variant="outline" disabled={blocked}>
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
                  <Button disabled={blocked}>
                    <Plus aria-hidden />
                    Add tool
                  </Button>
                </SheetTrigger>
                {(panel === 'add' || panel === 'configure') && (
                  <AddToolDrawer
                    close={closePanel}
                    catalog={data}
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
          {error} {data && 'Last known settings are shown. Refresh before making changes.'}
        </Alert>
      )}
      {loading && <Skeleton role="status" aria-label="Loading tools" className="h-28 rounded-lg" />}
      {!panel && failure && <Alert tone="danger">{failure}</Alert>}
      <Sheet open={!!connection} onOpenChange={(open) => {if (!open && !busy) closePanel();}}>
        {connection && <ConnectorDrawer key={connection.id} selection={connection} allowReview busy={busy || refreshing} onBusy={setBusy} reload={reload} close={closePanel} />}
      </Sheet>
      {data && <ToolsTable catalog={data} busy={blocked} onToggle={(...args) => void toggle(...args)} onManage={(item) => setManaged(item.id)} onConfigure={() => show('configure')} onRemove={() => show('remove')} />}
      {data && (
        <Dialog
          open={panel === 'remove'}
          onOpenChange={(open) => {
            if (!open) show(null);
          }}
        >
          <DialogContent closeDisabled={busy}>
            <DialogTitle>Remove web search?</DialogTitle>
            <DialogDescription>
              This turns off all web capabilities in draft chat{data.scraper ? ' and disables provider-assisted single-page imports' : ''}. Your connections and indexed pages stay in place.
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
              <Button variant="destructive" loading={busy} onClick={() => void save(webAssignments('', []), 'Web search removed')}>
                Remove tool
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </ScrollPage>
  );
}
