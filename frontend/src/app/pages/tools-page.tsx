import {Plus, SlidersHorizontal} from 'lucide-react';
import {useState} from 'react';
import {Link} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {AddToolDrawer} from '@/features/tools/add-tool-drawer';
import {ToolsTable} from '@/features/tools/tools-table';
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
  const [panel, setPanel] = useState<'add' | 'remove' | 'activity' | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const active = data?.integrations.find((item) => item.id === data.scraper && item.connected && item.verified);

  function show(next: typeof panel) {
    if (busy) return;
    setFailure('');
    setPanel(next);
  }

  async function save(change: Partial<Policy>, message: string) {
    setFailure('');
    setBusy(true);
    try {
      await updateTools(org, change);
      setPanel(null);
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
              <Sheet open={panel === 'add'} onOpenChange={(open) => show(open ? 'add' : null)}>
                <SheetTrigger asChild>
                  <Button>
                    <Plus aria-hidden />
                    Add tool
                  </Button>
                </SheetTrigger>
                {panel === 'add' && (
                  <AddToolDrawer
                    integrations={data.integrations}
                    active={active}
                    busy={busy}
                    error={failure}
                    onAdd={(item) => void save({scraper: item.id}, active ? `Switched to ${item.name}` : `Web page reader added with ${item.name}`)}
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
      {loading && <Skeleton role="status" aria-label="Loading tools" className="h-28 rounded-lg" />}
      {data && <ToolsTable active={active} onRemove={() => show('remove')} />}
      {active && (
        <Dialog
          open={panel === 'remove'}
          onOpenChange={(open) => {
            if (!open) show(null);
          }}
        >
          <DialogContent closeDisabled={busy}>
            <DialogTitle>Remove the web page reader?</DialogTitle>
            <DialogDescription>
              This stops new {active.name} reads in draft chat and single-page imports. Your connection and indexed pages stay in place.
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
              <Button variant="destructive" loading={busy} onClick={() => void save({scraper: null}, 'Web page reader removed')}>
                Remove tool
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </ScrollPage>
  );
}
