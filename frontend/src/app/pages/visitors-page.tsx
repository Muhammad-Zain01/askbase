import {useState} from 'react';
import {Link} from 'react-router';
import {MessagesSquare} from 'lucide-react';
import {ExchangeSheet} from '@/features/history/exchange-sheet';
import {ExchangesTable} from '@/features/history/exchanges-table';
import {useOrgId} from '@/features/organizations/organization-context';
import {listExchanges, type Exchange, type ExchangeFilters} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

const PAGE_SIZE = 50;
const ALL_RELEASES = 'all';
type View = 'all' | 'unanswered' | 'down';

/** What visitors asked, newest first: the questions to fix with content, and the ones worth turning into tests. */
export function VisitorsPage() {
  const orgId = useOrgId();
  const [view, setView] = useState<View>('all');
  const [release, setRelease] = useState<number | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [openId, setOpenId] = useState('');
  const filters: ExchangeFilters = {status: view === 'unanswered' ? 'no_answer' : '', feedback: view === 'down' ? 'down' : '', release, limit};
  const list = useResource(`visitors:${view}:${release ?? ALL_RELEASES}:${limit}`, (signal) => listExchanges(orgId, filters, signal), undefined, {keepPrevious: true});
  const data = list.data;
  const open: Exchange | null = data?.items.find((item) => item.id === openId) ?? null;
  const filtered = view !== 'all' || release !== null;

  const choose = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setLimit(PAGE_SIZE);
  };

  return (
    <ScrollPage>
      <PageHeader
        title="Visitors"
        description="Open a question to read its conversation."
        info="Kept for the period set on the Assistant page, then deleted. Turn a question into a test to see whether the assistant handles it, and to check that it keeps doing so after changes."
      />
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
          <ExchangesTable items={data.items} selectedId={openId} stale={list.stale} onOpen={(item) => setOpenId(item.id)} />
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
            <span aria-live="polite">
              Showing {data.items.length} of {pluralize(data.total, 'question')}
            </span>
            {data.items.length < data.total ? (
              <Button variant="outline" size="sm" loading={list.stale} onClick={() => setLimit(limit + PAGE_SIZE)}>
                Show more
              </Button>
            ) : null}
          </div>
        </>
      ) : null}
      {data && data.items.length === 0 ? (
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

      <ExchangeSheet
        exchange={open}
        onClose={() => setOpenId('')}
        onPromoted={() => {
          list.reload();
        }}
      />
    </ScrollPage>
  );
}
