import {useState} from 'react';
import {Link, useSearchParams} from 'react-router';
import {MessagesSquare} from 'lucide-react';
import {ConversationsTable} from '@/features/history/conversations-table';
import {useVisitorUpdates, VISITOR_REFRESH_FALLBACK_MS} from '@/features/history/use-visitor-updates';
import {ExchangesTable} from '@/features/history/exchanges-table';
import {Pager} from '@/features/history/pager';
import {useOrgId} from '@/features/organizations/organization-context';
import {listExchanges, type ExchangeFilters} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {TabPanel, Tabs} from '@/ui/tabs';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

const PAGE_SIZE = 50;
const ALL_VERSIONS = 'all';
type View = 'all' | 'unanswered' | 'down';

type VisitorsView = 'conversations' | 'messages';
const TABS = [
  {value: 'conversations', label: 'Threads'},
  {value: 'messages', label: 'Messages'},
] satisfies {value: VisitorsView; label: string}[];

export function VisitorsPage() {
  const [params, setParams] = useSearchParams();
  const view: VisitorsView = params.get('view') === 'messages' ? 'messages' : 'conversations';
  return (
    <ScrollPage>
      <PageHeader title="Conversations" info="Answered means the assistant gave a reply. Check the sources and visitor feedback to judge whether it was correct." />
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
  // Dashboard links here with the messages that need a look: ?view=messages&show=unanswered or show=down.
  const [params] = useSearchParams();
  const show = params.get('show');
  const [view, setView] = useState<View>(show === 'unanswered' || show === 'down' ? show : 'all');
  const [version, setVersion] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const filters: ExchangeFilters = {status: view === 'unanswered' ? 'no_answer' : '', feedback: view === 'down' ? 'down' : '', version, limit: PAGE_SIZE, offset};
  const list = useResource(`visitors:${view}:${version ?? ALL_VERSIONS}:${offset}`, (signal) => listExchanges(orgId, filters, signal), () => VISITOR_REFRESH_FALLBACK_MS, {keepPrevious: true});
  useVisitorUpdates(list.reload);
  const data = list.data;
  const filtered = view !== 'all' || version !== null;

  const choose = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setOffset(0);
  };

  return (
    <Card>
      <CardHeader title="Messages">
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented<View>
            size="sm"
            aria-label="Show"
            value={view}
            onValueChange={choose(setView)}
            options={[
              {value: 'all', label: 'All'},
              {value: 'unanswered', label: 'Unanswered'},
              {value: 'down', label: 'Not helpful'},
            ]}
          />
          {data && data.versions.length > 0 ? (
            <Select
              aria-label="Version"
              className="h-8 w-36 text-xs"
              value={version === null ? ALL_VERSIONS : String(version)}
              onValueChange={(value) => choose(setVersion)(value === ALL_VERSIONS ? null : Number(value))}
              options={[{value: ALL_VERSIONS, label: 'All versions'}, ...data.versions.map((number) => ({value: String(number), label: `Version ${number}`}))]}
            />
          ) : null}
          {data ? <span className="text-xs tabular-nums text-muted">{pluralize(data.total, 'message')}</span> : null}
        </div>
      </CardHeader>

      {list.error ? (
        <div className="p-(--pad)">
          <Alert tone="danger" title="Could not load visitor questions" action={<Button variant="outline" size="sm" onClick={list.reload}>Try again</Button>}>
            {list.error}
          </Alert>
        </div>
      ) : null}
      {list.loading ? (
        <div className="space-y-1.5 p-(--pad)" role="status" aria-label="Loading visitor questions">
          {Array.from({length: 5}, (_, index) => (
            <Skeleton key={index} className="h-8" />
          ))}
        </div>
      ) : null}

      {data && data.items.length > 0 ? (
        <>
          <ExchangesTable items={data.items} stale={list.stale} />
          <Pager offset={offset} pageSize={PAGE_SIZE} shown={data.items.length} total={data.total} noun="message" busy={list.stale} onPage={setOffset} />
        </>
      ) : null}
      {data && data.items.length === 0 && offset > 0 ? (
        <div className="p-(--pad)"><Button variant="outline" size="sm" onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous page</Button></div>
      ) : data && data.items.length === 0 ? (
        <EmptyState
          icon={<MessagesSquare aria-hidden />}
          title={filtered ? 'No questions match' : 'No visitor questions yet'}
          description={filtered ? 'Try another filter.' : 'Questions asked on the hosted page, the widget or the response endpoint appear here.'}
        >
          {filtered ? null : (
            <Link to="/channels" className={buttonVariants({variant: 'outline'})}>
              Go to Channels
            </Link>
          )}
        </EmptyState>
      ) : null}
    </Card>
  );
}
