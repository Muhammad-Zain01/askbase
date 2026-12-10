import {useState} from 'react';
import {Link, useSearchParams} from 'react-router';
import {MessagesSquare} from 'lucide-react';
import {ConversationsTable} from '@/features/history/conversations-table';
import {useVisitorUpdates, VISITOR_REFRESH_FALLBACK_MS} from '@/features/history/use-visitor-updates';
import {ExchangesTable} from '@/features/history/exchanges-table';
import {useOrgId} from '@/features/organizations/organization-context';
import {listExchanges, type ExchangeFilters} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {TabPanel, Tabs} from '@/ui/tabs';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

const PAGE_SIZE = 50;
const ALL_RELEASES = 'all';
type View = 'all' | 'unanswered' | 'down';

type VisitorsView = 'conversations' | 'messages';
const TABS = [
  {value: 'conversations', label: 'Conversations'},
  {value: 'messages', label: 'Messages'},
] satisfies {value: VisitorsView; label: string}[];

export function VisitorsPage() {
  const [params, setParams] = useSearchParams();
  const view: VisitorsView = params.get('view') === 'messages' ? 'messages' : 'conversations';
  return (
    <ScrollPage>
      <PageHeader title="Visitors" description="Review visitor conversations and feedback." />
      <Tabs id="visitors" aria-label="Visitor history" items={TABS} value={view}
        onValueChange={(next) => setParams(next === 'messages' ? {view: next} : {})} />
      <TabPanel id="visitors" value={view}>
        {view === 'conversations' ? <ConversationsTable /> : <VisitorMessages />}
      </TabPanel>
    </ScrollPage>
  );
}

function VisitorMessages() {
  const orgId = useOrgId();
  const [view, setView] = useState<View>('all');
  const [release, setRelease] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const filters: ExchangeFilters = {status: view === 'unanswered' ? 'no_answer' : '', feedback: view === 'down' ? 'down' : '', release, limit: PAGE_SIZE, offset};
  const list = useResource(`visitors:${view}:${release ?? ALL_RELEASES}:${offset}`, (signal) => listExchanges(orgId, filters, signal), () => VISITOR_REFRESH_FALLBACK_MS, {keepPrevious: true});
  useVisitorUpdates(list.reload);
  const data = list.data;
  const filtered = view !== 'all' || release !== null;

  const choose = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setOffset(0);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<View>
          aria-label="Show"
          value={view}
          onValueChange={choose(setView)}
          options={[
            {value: 'all', label: 'All'},
            {value: 'unanswered', label: 'Unanswered'},
            {value: 'down', label: 'Not helpful'},
          ]}
        />
        {data && data.releases.length > 0 ? (
          <Select
            aria-label="Release"
            className="w-44"
            value={release === null ? ALL_RELEASES : String(release)}
            onValueChange={(value) => choose(setRelease)(value === ALL_RELEASES ? null : Number(value))}
            options={[{value: ALL_RELEASES, label: 'All releases'}, ...data.releases.map((number) => ({value: String(number), label: `Release ${number}`}))]}
          />
        ) : null}
      </div>

      {list.error ? (
        <Alert tone="danger" title="Could not load visitor questions" action={<Button variant="outline" size="sm" onClick={list.reload}>Try again</Button>}>
          {list.error}
        </Alert>
      ) : null}
      {list.loading ? (
        <div className="space-y-2" role="status" aria-label="Loading visitor questions">
          {Array.from({length: 5}, (_, index) => (
            <Skeleton key={index} className="h-12" />
          ))}
        </div>
      ) : null}

      {data && data.items.length > 0 ? (
        <>
          <ExchangesTable items={data.items} stale={list.stale} />
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
            <span aria-live="polite">
              {list.stale ? 'Loading messages…' : `${offset + 1}–${offset + data.items.length} of ${pluralize(data.total, 'message')}`}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={list.stale || offset === 0} onClick={() => setOffset(offset - PAGE_SIZE)}>Previous</Button>
              <Button variant="outline" size="sm" disabled={list.stale || offset + PAGE_SIZE >= data.total} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</Button>
            </div>
          </div>
        </>
      ) : null}
      {data && data.items.length === 0 && offset > 0 ? (
        <Button variant="outline" size="sm" onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous page</Button>
      ) : data && data.items.length === 0 ? (
        <div className="rounded-lg border border-border">
          <EmptyState
            icon={<MessagesSquare aria-hidden />}
            title={filtered ? 'No questions match' : 'No visitor questions yet'}
            description={filtered ? 'Try another filter.' : 'Questions asked on the hosted page, the widget or the response endpoint appear here.'}
          >
            {filtered ? null : (
              <Link to="/assistant" className={buttonVariants({variant: 'outline'})}>
                Go to Assistant
              </Link>
            )}
          </EmptyState>
        </div>
      ) : null}
    </>
  );
}
