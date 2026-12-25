import type {Dashboard} from '@/lib/api/dashboard';
import {pluralize} from '@/lib/format';
import type {ChartDay} from './daily-chart';

export const series = [
  {key: 'answered', label: 'Answered', color: 'bg-primary', text: 'text-primary'},
  {key: 'conversation', label: 'Conversational', color: 'bg-muted', text: 'text-muted'},
  {key: 'no_answer', label: 'Unanswered', color: 'bg-warning', text: 'text-warning'},
] as const;

type Bucket = Dashboard['daily'][number];
export function activityDay(row: Bucket): ChartDay {
  return {
    day: row.day, coverage: row.coverage,
    note: row.coverage === 'unavailable' ? 'Outside retained history' : undefined,
    summary: row.coverage === 'unavailable' ? 'Outside retained history' :
      pluralize(row.answered + row.conversation + row.no_answer, 'exchange'),
    series: series.map(({key, label, color}) => ({label, color, value: row[key]?.toString() ?? null})),
  };
}
