import {useState, type ReactNode} from 'react';
import {Link} from 'react-router';
import {ActivityChart} from '@/features/dashboard/activity-chart';
import {UsageCard} from '@/features/dashboard/usage-card';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {useDashboard} from '@/features/dashboard/use-dashboard';
import type {Dashboard} from '@/lib/api/dashboard';
import {pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardContent} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

function Metric({label, value, children}: {label: string; value: ReactNode; children: ReactNode}) {
  return (
    <Card role="group" aria-label={label}>
      <CardContent className="space-y-2">
        <div className="text-xs font-medium text-muted">{label}</div>
        <div className="break-words text-base font-semibold tabular-nums sm:text-xl">{value}</div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">{children}</div>
      </CardContent>
    </Card>
  );
}

function Summary({data, retry}: {data: Dashboard; retry: () => void}) {
  const unavailable = data.release_status === 'unavailable';
  const release = unavailable ? 'Unavailable' : data.live_release ? `r${data.live_release}` : 'No release';
  const rated = data.up + data.down;
  return (
    <>
      {unavailable && <Alert tone="danger" title="Could not check the live release" action={<Button variant="outline" size="sm" onClick={retry}>Try again</Button>}>Visitor activity is still available.</Alert>}
      <div className="grid gap-3 min-[350px]:grid-cols-2 lg:grid-cols-4">
        <Metric label="Live release" value={release}>
          <Badge dot tone={data.published ? 'success' : 'neutral'}>{data.published ? 'Sharing on' : 'Sharing off'}</Badge>
          <Link to="/releases" className="text-fg underline">Releases</Link>
        </Metric>
        <Metric label="Active conversations" value={data.active_conversations}>
          {pluralize(data.completed, 'completed exchange')}
        </Metric>
        <Metric label="Unanswered questions" value={data.unanswered}>
          <Link to="/visitors" className="text-fg underline">View visitor history</Link>
        </Metric>
        <Metric label="Feedback" value={rated ? `${data.up} up · ${data.down} down` : 'Unrated'}>
          {pluralize(rated, 'rated exchange')}
        </Metric>
      </div>
      {data.completed === 0 && (
        <Card>
          <EmptyState title="No visitor activity in this period" description="Add a source to prepare your draft, or try a question in Chat.">
            <Link className={buttonVariants({variant: 'primary'})} to="/knowledge">Manage sources</Link>
            <Link className={buttonVariants({variant: 'outline'})} to="/chat">Try Draft chat</Link>
          </EmptyState>
        </Card>
      )}
      <ActivityChart data={data} />
    </>
  );
}

export function DashboardPage() {
  const [period, setPeriod] = useState<'7' | '30'>('7');
  const admin = useIsAdmin();
  const days = period === '7' ? 7 : 30;
  const summary = useDashboard(days);
  return (
    <ScrollPage>
      <PageHeader title="Dashboard" description="Visitor activity and the current live release."
        actions={<Segmented aria-label="Activity period" value={period} onValueChange={setPeriod}
          options={[{value: '7', label: '7 days'}, {value: '30', label: '30 days'}]} />} />
      {summary.loading && <Skeleton className="h-40" role="status" aria-label="Loading dashboard" />}
      {summary.error && <Alert tone="danger" title="Could not load dashboard" action={<Button variant="outline" size="sm" onClick={summary.reload}>Try again</Button>}>{summary.error}</Alert>}
      {summary.data && !summary.error && <Summary data={summary.data} retry={summary.reload} />}
      {admin && <UsageCard days={days} />}
    </ScrollPage>
  );
}
