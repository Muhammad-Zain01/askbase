import {Plus, SlidersHorizontal} from 'lucide-react';
import {useId, useState} from 'react';
import {Link} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {ToolDrawer} from '@/features/tools/tool-drawer';
import {activeCapabilities, webAssignments} from '@/features/tools/web-tools';
import {ToolsTable} from '@/features/tools/tools-table';
import {getTools, updateTools, switchTool, type Connector, type Policy} from '@/lib/api/tools';
import {errorMessage} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {Checkbox} from '@/ui/checkbox';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {Sheet, SheetClose, SheetContent, SheetTrigger} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function ToolsPage() {
  const org = useOrgId();
  const {data, error, loading, refreshing, reload} = useResource(org, (signal) => getTools(org, signal));
  const formId = useId();
  const [panel, setPanel] = useState<'remove' | 'activity' | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const blocked = busy || refreshing || !!error;

  function closePanel() {
    setPanel(null);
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
        info="Switch tools on or off for draft chat. A version uses the tools chosen when it was published; evaluations read the knowledge only."
        actions={
          data && (
            <>
              <Sheet open={panel === 'activity'} onOpenChange={(open) => show(open ? 'activity' : null)}>
                <SheetTrigger asChild>
                  <Button variant="outline" disabled={blocked}>
                    <SlidersHorizontal aria-hidden />
                    Activity settings
                  </Button>
                </SheetTrigger>
                <SheetContent
                  title="Activity in chat"
                  description={
                    <>
                      Choose who sees tool activity. Manage visitor citations in{' '}
                      <Link to="/channels#answers" className="text-link">Answer settings</Link>.
                    </>
                  }
                  closeDisabled={busy}
                  footer={
                    <>
                      <SheetClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></SheetClose>
                      <Button type="submit" form={formId} loading={busy}>Save changes</Button>
                    </>
                  }
                >
                  <form
                    id={formId}
                    className="space-y-4"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const form = new FormData(event.currentTarget);
                      void save(
                        {workspace_activity: form.has('workspace_activity'), visitor_activity: form.has('visitor_activity')},
                        'Activity settings saved',
                      );
                    }}
                  >
                    <div className="space-y-3">
                      {(['workspace_activity', 'visitor_activity'] as const).map((field) => (
                        <label key={field} className="flex items-center gap-2 text-sm">
                          <Checkbox name={field} defaultChecked={data[field]} disabled={busy} />
                          {field === 'workspace_activity' ? 'Show tool activity in workspace chat' : 'Show tool activity to visitors'}
                        </label>
                      ))}
                    </div>
                    {failure && <Alert tone="danger">{failure}</Alert>}
                  </form>
                </SheetContent>
              </Sheet>
              <ToolDrawer available={data.supabase_available} projects={data.connectors} added={activeCapabilities(data).length > 0}>
                <Button disabled={blocked}>
                  <Plus aria-hidden />
                  Add tool
                </Button>
              </ToolDrawer>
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
      {data && <ToolsTable catalog={data} busy={blocked} onToggle={(...args) => void toggle(...args)} onRemove={() => show('remove')} />}
      {data && panel === 'remove' && (
        <ConfirmSheet
          title="Remove web search?"
          description={<>This turns off all web capabilities in draft chat{data.scraper ? ' and disables provider-assisted single-page imports' : ''}. Your connections and indexed pages stay in place.</>}
          action="Remove tool"
          busy={busy}
          error={failure}
          onClose={closePanel}
          onConfirm={() => void save(webAssignments('', []), 'Web search removed')}
        />
      )}
    </ScrollPage>
  );
}
