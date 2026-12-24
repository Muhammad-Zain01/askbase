import {useState} from 'react';
import {Link} from 'react-router';
import {ActivityChart, ReplySummary} from '@/features/dashboard/activity-chart';
import {LiveChannels} from '@/features/dashboard/live-channels';
import {RecentConversations} from '@/features/dashboard/recent-conversations';
import {StatCards} from '@/features/dashboard/stat-cards';
import {UsageCard} from '@/features/dashboard/usage-card';
import {useDashboard} from '@/features/dashboard/use-dashboard';
import {useIsAdmin} from '@/features/organizations/organization-context';
import type {Dashboard} from '@/lib/api/dashboard';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

const timestamp = new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC'});
const columns = 'grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]';

/** Say so when the period reaches back further than the history that is kept. */
function historyStart(data: Dashboard) {
  return Date.parse(data.effective_from) > Date.parse(data.requested_from)
    ? `Showing history since ${timestamp.format(new Date(data.effective_from))} UTC` : undefined;
}

export function DashboardPage() {
  const [period, setPeriod] = useState<'7' | '30'>('7');
  const admin = useIsAdmin();
  const days = period === '7' ? 7 : 30;
  const summary = useDashboard(days);
  const data = summary.error ? undefined : summary.data;
  return (
    <ScrollPage>
      <PageHeader title="Dashboard" description={data && historyStart(data)}
        actions={<Segmented aria-label="Activity period" value={period} onValueChange={setPeriod}
          options={[{value: '7', label: '7 days'}, {value: '30', label: '30 days'}]} />} />
      {summary.loading && (
        <div role="status" aria-label="Loading dashboard" className="space-y-6">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {Array.from({length: 4}, (_, index) => <Skeleton key={index} className="h-36 rounded-lg" />)}
          </div>
          <Skeleton className="h-80 rounded-lg" />
        </div>
      )}
      {summary.error && <Alert tone="danger" title="Could not load dashboard" action={<Button variant="outline" size="sm" onClick={summary.reload}>Try again</Button>}>{summary.error}</Alert>}
      {data && <>
        <StatCards data={data} admin={admin} />
        {data.completed === 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm font-medium">No exchanges in available history</p>
            <Link className={buttonVariants({variant: 'outline', size: 'sm'})} to="/knowledge">Manage sources</Link>
            <Link className={buttonVariants({variant: 'outline', size: 'sm'})} to="/chat">Try Draft chat</Link>
          </div>
        )}
        <div className={columns}>
          <ActivityChart data={data} />
          <ReplySummary data={data} />
        </div>
      </>}
      <div className={columns}>
        <RecentConversations />
        {data && <LiveChannels serving={data.serving} admin={admin} />}
      </div>
      {admin && <UsageCard days={days} />}
    </ScrollPage>
  );
}
