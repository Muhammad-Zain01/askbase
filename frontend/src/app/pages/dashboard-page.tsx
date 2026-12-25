import {useState} from 'react';
import {Link} from 'react-router';
import {ActivityChart, ReplySummary} from '@/features/dashboard/activity-chart';
import {LiveChannels} from '@/features/dashboard/live-channels';
import {BusiestOperations} from '@/features/dashboard/operations';
import {RecentConversations} from '@/features/dashboard/recent-conversations';
import {SpendCard} from '@/features/dashboard/spend';
import {StatCards} from '@/features/dashboard/stat-cards';
import {useDashboard} from '@/features/dashboard/use-dashboard';
import {useUsage} from '@/features/dashboard/use-usage';
import {useIsAdmin} from '@/features/organizations/organization-context';
import type {Dashboard} from '@/lib/api/dashboard';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

const timestamp = new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC'});
const range = new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', timeZone: 'UTC'});
const gap = 'gap-2.5 md:gap-3.5';

/** The dates of the period, or since when there is history if the period reaches back further than what is kept. */
function dates(data: Dashboard) {
  return Date.parse(data.effective_from) > Date.parse(data.requested_from)
    ? `Showing history since ${timestamp.format(new Date(data.effective_from))} UTC`
    : range.formatRange(new Date(data.requested_from), new Date(data.computed_at));
}

/** Four equal columns: the numbers on top, the charts and conversations over three of them and the channels down the side. */
export function DashboardPage() {
  const [period, setPeriod] = useState<'7' | '30'>('7');
  const admin = useIsAdmin();
  const days = period === '7' ? 7 : 30;
  const summary = useDashboard(days);
  const usage = useUsage(days, admin);
  const data = summary.error ? undefined : summary.data;
  return (
    <ScrollPage>
      <PageHeader title="Dashboard" description={data ? dates(data) : ' '}
        actions={<Segmented aria-label="Activity period" value={period} onValueChange={setPeriod} className="bg-surface max-md:flex max-md:w-full max-md:[&>button]:flex-1"
          options={[{value: '7', label: '7 days'}, {value: '30', label: '30 days'}]} />} actionClassName="max-md:w-full" />
      {summary.error && <Alert tone="danger" title="Could not load dashboard" action={<Button variant="outline" size="sm" onClick={summary.reload}>Try again</Button>}>{summary.error}</Alert>}
      {summary.loading && <p role="status" aria-label="Loading dashboard" className="sr-only">Loading dashboard</p>}
      <div className="@container">
        <div className={cn('grid grid-cols-1 @[59rem]:grid-cols-4', gap)}>
          <div className={cn('col-span-full grid grid-cols-2', admin ? '@[59rem]:grid-cols-4' : '@2xl:grid-cols-3', gap)}>
            {data && <StatCards data={data} wide={!admin} />}
            {summary.loading && [0, 1, 2].map(index => <Skeleton key={index} className="min-h-41.5 rounded-xl" />)}
            {admin && <SpendCard usage={usage} />}
          </div>
          {data?.completed === 0 && (
            <div className="col-span-full flex flex-wrap items-center gap-2 px-1">
              <p className="mr-auto text-sm font-medium">No exchanges in available history</p>
              <Link className={cn(buttonVariants({variant: 'outline', size: 'sm'}))} to="/knowledge">Manage sources</Link>
              <Link className={cn(buttonVariants({variant: 'outline', size: 'sm'}))} to="/chat">Try Draft chat</Link>
            </div>
          )}
          <div className={cn('grid min-w-0 grid-cols-1 content-start @2xl:grid-cols-3 @[59rem]:grid-rows-[auto_1fr] @[59rem]:col-span-3', gap)}>
            {data && <><ActivityChart data={data} /><ReplySummary data={data} /></>}
            {summary.loading && <Skeleton className="h-80 rounded-xl @2xl:col-span-full" />}
            <RecentConversations />
          </div>
          <div className={cn('grid min-w-0 grid-cols-1 @2xl:grid-cols-2 @2xl:[&>*:only-child]:col-span-full @[59rem]:flex @[59rem]:flex-col', gap)}>
            {data && <LiveChannels serving={data.serving} admin={admin} />}
            {usage.data && !usage.error && <BusiestOperations data={usage.data} />}
          </div>
        </div>
      </div>
    </ScrollPage>
  );
}
