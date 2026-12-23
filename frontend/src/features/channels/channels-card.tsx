import {Radio, Search, SearchX} from 'lucide-react';
import type {ReactNode} from 'react';
import {useSearchParams} from 'react-router';
import {CHANNEL_KINDS, type Channel, type ChannelKind} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {filterChannels, isFiltered, NO_FILTERS, readFilters, writeFilters, type ChannelFilters} from './channel-rows';
import {ChannelsTable} from './channels-table';
import {CHANNEL_TYPES, STATUS_KEYS, STATUS_LABELS} from './status';

/**
 * Every channel in one card: a toolbar with search, a kind filter and a status filter, then the table. Filtering
 * happens here, on the list that is already loaded, and the filters live in the address (replacing the entry while
 * typing), so a channel's page can return to the same view.
 */
export function ChannelsCard({channels, addButton, ...actions}: {
  /** Undefined while the list loads. */
  channels: readonly Channel[] | undefined;
  addButton: ReactNode;
  pending: string | null;
  onToggle: (channel: Channel) => void;
  onChangeVersion: (channel: Channel) => void;
  onRemove: (channel: Channel) => void;
}) {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const {rows, kinds, statuses} = filterChannels(channels ?? [], filters);
  const change = (next: Partial<ChannelFilters>) => setParams(writeFilters({...filters, ...next}), {replace: true});
  const total = channels?.length ?? 0;

  return (
    <Card className="overflow-hidden">
      <CardHeader actions={total ? <span role="status" className="mr-1 text-xs tabular-nums text-muted">{pluralize(rows.length, 'channel')}</span> : undefined}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {total ? (
            <>
              <Input
                leading={<Search aria-hidden />}
                aria-label="Search channels"
                placeholder="Search channels"
                className="h-8 w-full min-w-40 sm:w-56"
                type="search"
                value={filters.search}
                onChange={(event) => change({search: event.target.value})}
              />
              <Select
                aria-label="Kind"
                prefix="Kind:"
                className="h-8 w-auto min-w-36"
                value={filters.kind}
                onValueChange={(kind) => change({kind: kind as ChannelKind | 'all'})}
                options={[
                  {value: 'all', label: 'All', detail: String(Object.values(kinds).reduce((sum, count) => sum + count, 0))},
                  ...CHANNEL_KINDS.map((kind) => ({value: kind, label: CHANNEL_TYPES[kind].label, detail: String(kinds[kind])})),
                ]}
              />
              <Select
                aria-label="Status"
                prefix="Status:"
                className="h-8 w-auto min-w-36"
                value={filters.status}
                onValueChange={(status) => change({status: status as ChannelFilters['status']})}
                options={[
                  {value: 'all', label: 'All', detail: String(Object.values(statuses).reduce((sum, count) => sum + count, 0))},
                  ...STATUS_KEYS.map((status) => ({value: status, label: STATUS_LABELS[status], detail: String(statuses[status])})),
                ]}
              />
            </>
          ) : (
            <h2 className="text-base font-semibold tracking-tight">Your channels</h2>
          )}
        </div>
      </CardHeader>
      {!channels ? (
        <div className="space-y-px p-(--pad)" aria-label="Loading channels" role="status">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : total === 0 ? (
        <EmptyState icon={<Radio aria-hidden />} title="No channels yet" description="Add a channel to let people use your assistant on the web, from your server, in Slack or Telegram, or by email.">
          {addButton}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState icon={<SearchX aria-hidden />} title="No matching channels" description="Try another name, kind or status.">
          <Button variant="outline" size="sm" onClick={() => setParams(writeFilters(NO_FILTERS), {replace: true})}>Clear filters</Button>
        </EmptyState>
      ) : (
        <ChannelsTable channels={rows} search={isFiltered(filters) ? `?${params.toString()}` : ''} {...actions} />
      )}
    </Card>
  );
}
