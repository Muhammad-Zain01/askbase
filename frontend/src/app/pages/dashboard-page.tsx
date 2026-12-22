import {CircleHelp, MessagesSquare, Radio, ThumbsUp, type LucideIcon} from 'lucide-react';
import {useState, type ReactNode} from 'react';
import {Link} from 'react-router';
import {ActivityChart, ReplySummary} from '@/features/dashboard/activity-chart';
import {UsageCard} from '@/features/dashboard/usage-card';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {CHANNEL_TYPES} from '@/features/channels/status';
import {useDashboard} from '@/features/dashboard/use-dashboard';
import type {Dashboard} from '@/lib/api/dashboard';
import {pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardHeader} from '@/ui/card';
import {InfoTip} from '@/ui/info-tip';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

function Metric({label, value, icon: Icon, info, children}: {label: string; icon: LucideIcon; info?: string; value: ReactNode; children: ReactNode}) {
  return (
    <div role="group" aria-label={label} className="@container min-w-0 bg-surface p-3 sm:p-4 xl:px-5">
      <div className="flex items-center gap-1 text-xs font-medium text-muted @max-[13rem]:min-h-10">
        <span className="mr-1 grid size-7 shrink-0 place-items-center rounded-md bg-primary/8 text-primary @max-[13rem]:hidden"><Icon aria-hidden className="size-4" /></span>
        <span>{label}</span>
        {info && <InfoTip label={label}>{info}</InfoTip>}
      </div>
      <div className="mt-2 break-words text-lg font-semibold tracking-tight tabular-nums sm:text-xl">{value}</div>
      <div className="mt-1 flex min-h-6 flex-wrap items-center gap-2 text-xs text-muted">{children}</div>
    </div>
  );
}

function ServingCard({serving, admin}: {serving: Dashboard['serving']; admin: boolean}) {
  return (
    <Card className="min-w-0">
      <CardHeader title="Versions in use" actions={admin && <Link className="text-link text-xs" to="/channels">Channels</Link>} />
      {serving.length === 0 ? (
        <p role="status" className="px-(--pad) py-4 text-sm text-muted">
          No channels are on.
        </p>
      ) : (
        <ul aria-label="Versions in use" className="max-h-96 divide-y divide-border overflow-auto">
          {serving.map((channel) => {
            const {icon: Icon, label} = CHANNEL_TYPES[channel.kind];
            return (
              <li key={channel.id} className="flex items-center gap-3 px-(--pad) py-4 text-sm">
                <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/8 text-primary">
                  <Icon className="size-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-x-2">
                    <span className="min-w-0 break-words font-medium">
                      {admin ? <Link to={`/channels/${encodeURIComponent(channel.id)}`} className="focus-ring rounded-sm hover:underline">{channel.name}</Link> : channel.name}
                    </span>
                    {channel.name !== label && <span className="text-xs text-muted">{label}</span>}
                  </div>
                  <div className="text-xs text-muted tabular-nums">
                    {channel.version === null ? 'No version' : `Version ${channel.version} · ${channel.pinned ? 'Pinned' : 'Follows latest'}`}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Summary({data}: {data: Dashboard}) {
  const rated = data.up + data.down;
  return (
    <>
      <Card className="col-span-full grid grid-cols-2 gap-px overflow-hidden bg-border lg:grid-cols-4">
        <Metric icon={MessagesSquare} label="Active conversations" value={data.active_conversations}
          info="Each conversation counts once across the available history in this period.">
          {pluralize(data.completed, 'completed exchange')}
        </Metric>
        <Metric icon={CircleHelp} label="Unanswered questions" value={data.unanswered}
          info="Counts replies that reported insufficient information. Incorrect replies can still count as answered.">
          <Link to="/visitors" className="text-link">View visitor history</Link>
        </Metric>
        <Metric icon={ThumbsUp} label="Feedback" value={rated ? `${data.up} up · ${data.down} down` : 'Unrated'}>
          {pluralize(rated, 'rated exchange')}
        </Metric>
        <Metric icon={Radio} label="Channels on" value={data.serving.length}>
          <Badge dot tone={data.published ? 'success' : 'neutral'}>{data.published ? 'Sharing on' : 'Sharing off'}</Badge>
        </Metric>
      </Card>
      {data.completed === 0 && (
        <div className="col-span-full flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm font-medium">No exchanges in available history</p>
          <Link className={buttonVariants({variant: 'outline', size: 'sm'})} to="/knowledge">Manage sources</Link>
          <Link className={buttonVariants({variant: 'outline', size: 'sm'})} to="/chat">Try Draft chat</Link>
        </div>
      )}
      <ActivityChart data={data} />
      <ReplySummary data={data} />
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
      <PageHeader title="Dashboard" description={summary.data && Date.parse(summary.data.effective_from) > Date.parse(summary.data.requested_from) ? 'Showing available history only' : undefined}
        actions={<Segmented aria-label="Activity period" value={period} onValueChange={setPeriod}
          options={[{value: '7', label: '7 days'}, {value: '30', label: '30 days'}]} />} />
      {summary.loading && <Skeleton className="h-40" role="status" aria-label="Loading dashboard" />}
      {summary.error && <Alert tone="danger" title="Could not load dashboard" action={<Button variant="outline" size="sm" onClick={summary.reload}>Try again</Button>}>{summary.error}</Alert>}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {summary.data && !summary.error && <Summary data={summary.data} />}
        {admin && <UsageCard days={days} />}
        {summary.data && !summary.error && <ServingCard serving={summary.data.serving} admin={admin} />}
      </div>
    </ScrollPage>
  );
}
