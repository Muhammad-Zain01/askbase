import {Plus, SlidersHorizontal} from 'lucide-react';
import {useId, useState} from 'react';
import {Link} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {ToolDrawer} from '@/features/tools/tool-drawer';
import {ToolGroups} from '@/features/tools/tool-groups';
import {useToolAction} from '@/features/tools/use-tool-action';
import {toolCount} from '@/features/tools/web-tools';
import {getTools, updateTools, switchTool} from '@/lib/api/tools';
import {useResource} from '@/lib/use-resource';
import {Checkbox} from '@/ui/checkbox';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {SearchInput} from '@/ui/search-input';
import {Sheet, SheetClose, SheetContent, SheetTrigger} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function ToolsPage() {
  const org = useOrgId();
  const {data, error, loading, refreshing, reload} = useResource(org, (signal) => getTools(org, signal));
  const formId = useId();
  const [activity, setActivity] = useState(false);
  const [query, setQuery] = useState('');
  const action = useToolAction(reload);
  const {busy, error: failure, run, clearError} = action;
  const blocked = busy || refreshing || !!error;

  function showActivity(open: boolean) {
    if (busy) return;
    clearError();
    setActivity(open);
  }

  return (
    <ScrollPage>
      <PageHeader
        title="Tools"
        info="Choose what draft chat can use. Open an app to switch its own tools. A version uses the tools chosen when it was published. Evaluations use the tools of what they test."
        actions={
          data && (
            <>
              <Sheet open={activity} onOpenChange={showActivity}>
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
                      const change = {workspace_activity: form.has('workspace_activity'), visitor_activity: form.has('visitor_activity')};
                      void run(() => updateTools(org, change), () => {
                        setActivity(false);
                        toast.success('Activity settings saved');
                      });
                    }}
                  >
                    <div className="space-y-3">
                      {(['workspace_activity', 'visitor_activity'] as const).map((field) => (
                        <label key={field} className="flex items-center gap-2 text-sm">
                          <Checkbox name={field} defaultChecked={data[field]} disabled={busy} />
                          {field === 'workspace_activity' ? 'Show tool activity in workspace chat and Conversations' : 'Show tool activity to visitors'}
                        </label>
                      ))}
                    </div>
                    {failure && <Alert tone="danger">{failure}</Alert>}
                  </form>
                </SheetContent>
              </Sheet>
              <ToolDrawer catalog={data} reload={reload}>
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
      {loading && <Skeleton role="status" aria-label="Loading tools" className="h-28 rounded-xl" />}
      {!activity && failure && <Alert tone="danger" title="Changes were not saved">{failure}</Alert>}
      {data && (
        <>
          {toolCount(data) > 9 && <SearchInput label="Search tools" className="sm:w-64" value={query} onChange={setQuery} />}
          <ToolGroups reload={reload} catalog={data} query={query} busy={blocked}
            onToggle={(name, enabled, item) => void run(() => switchTool(org, name, enabled, item))} />
        </>
      )}
    </ScrollPage>
  );
}
