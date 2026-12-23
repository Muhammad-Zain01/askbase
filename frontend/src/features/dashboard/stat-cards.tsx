import {CircleHelp, MessagesSquare, Radio, ThumbsUp, type LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link} from 'react-router';
import type {Dashboard} from '@/lib/api/dashboard';
import {pluralize} from '@/lib/format';
import {Card} from '@/ui/card';
import {InfoTip} from '@/ui/info-tip';

function Stat({label, value, icon: Icon, info, children}: {label: string; icon: LucideIcon; info?: string; value: ReactNode; children: ReactNode}) {
  return (
    <Card role="group" aria-label={label} className="@container flex min-w-0 flex-col p-4 sm:p-(--pad)">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-h-9 min-w-0 items-center gap-1 text-sm font-medium text-muted">
          <span>{label}</span>
          {info && <InfoTip label={label}>{info}</InfoTip>}
        </div>
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/8 text-primary @max-[11rem]:hidden"><Icon aria-hidden className="size-[18px]" /></span>
      </div>
      <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">{children}</div>
    </Card>
  );
}

/** The period at a glance. A count that needs a look links to the messages behind it. */
export function StatCards({data, admin}: {data: Dashboard; admin: boolean}) {
  const rated = data.up + data.down;
  const answered = data.daily.reduce((sum, day) => sum + (day.answered ?? 0), 0);
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat icon={MessagesSquare} label="Active conversations" value={data.active_conversations}
        info="Each conversation counts once across the available history in this period.">
        <span>{pluralize(data.completed, 'completed exchange')}</span>
      </Stat>
      <Stat icon={CircleHelp} label="Unanswered questions" value={data.unanswered}
        info="Counts replies that reported insufficient information. Incorrect replies can still count as answered. Greetings and small talk are left out of the total.">
        <span>of {pluralize(answered + data.unanswered, 'question')}</span>
        {data.unanswered > 0 && <Link to="/visitors?view=messages&show=unanswered" className="text-link">Review unanswered</Link>}
      </Stat>
      <Stat icon={ThumbsUp} label="Feedback" value={rated ? `${Math.round(data.up / rated * 100)}%` : '—'}
        info="The share of rated replies that visitors marked as helpful.">
        <span>{rated ? `${data.up} up · ${data.down} down` : 'Unrated'}</span>
        {data.down > 0 && <Link to="/visitors?view=messages&show=down" className="text-link">Review not helpful</Link>}
      </Stat>
      <Stat icon={Radio} label="Channels on" value={data.serving.length}>
        {data.serving.length > 0
          ? <span className="line-clamp-2 min-w-0 break-words">{data.serving.map(channel => channel.name).join(', ')}</span>
          : admin ? <Link to="/channels" className="text-link">Turn on a channel</Link> : <span>Visitors cannot reach the assistant</span>}
      </Stat>
    </div>
  );
}
