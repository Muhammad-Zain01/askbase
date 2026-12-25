import {CircleHelp, MessagesSquare, ThumbsUp} from 'lucide-react';
import {Link} from 'react-router';
import type {Dashboard} from '@/lib/api/dashboard';
import {pluralize} from '@/lib/format';
import {helpfulShare} from './chart-math';
import {cardAction, Stat} from './stat';
import {Trend} from './trend';

/** The period at a glance. A card opens the conversations or messages behind its number. */
export function StatCards({data, wide}: {data: Dashboard; wide: boolean}) {
  const rated = data.up + data.down;
  const answered = data.daily.reduce((sum, day) => sum + (day.answered ?? 0), 0);
  return <>
    <Stat lead icon={MessagesSquare} label="Conversations" value={data.active_conversations.toLocaleString('en-US')} className={wide ? 'max-@2xl:col-span-2' : undefined}
      title={<Link to="/visitors" className={cardAction}>Conversations</Link>} detail={pluralize(data.completed, 'completed exchange')}>
      <Trend running values={data.daily.map(day => day.conversations)} />
    </Stat>
    <Stat icon={CircleHelp} label="Unanswered questions" value={data.unanswered.toLocaleString('en-US')}
      title={data.unanswered > 0 ? <Link to="/visitors?view=messages&show=unanswered" className={cardAction}>Unanswered questions</Link> : undefined}
      detail={`of ${pluralize(answered + data.unanswered, 'question')}`}>
      <Trend running values={data.daily.map(day => day.no_answer)} />
    </Stat>
    <Stat icon={ThumbsUp} label="Feedback" value={rated ? `${Math.round(data.up / rated * 100)}%` : '—'}
      title={data.down > 0 ? <Link to="/visitors?view=messages&show=down" className={cardAction}>Feedback</Link> : undefined}
      detail={rated ? `${data.up} helpful · ${data.down} not helpful` : 'No ratings yet'}>
      <Trend top={100} values={helpfulShare(data.daily)} />
    </Stat>
  </>;
}
