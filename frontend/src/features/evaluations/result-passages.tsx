import type {Passage, Result} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {Section} from './section';

interface PassageListProps {
  passages: Passage[];
  cited: Set<number>;
  /** Whether a passage behind the cause states the good answer, by its number. */
  says: Map<number, boolean>;
}

function PassageList({passages, cited, says}: PassageListProps) {
  return (
    <ol className="space-y-2">
      {passages.map((passage) => {
        const agrees = says.get(passage.id);
        return (
          <li key={passage.id} className="rounded-xl bg-background px-4 py-3 text-sm">
            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <span className="mr-auto min-w-0 truncate">[{passage.id}] {passage.source_title || passage.source_url || passage.filename}{passage.page !== null ? ` · page ${passage.page}` : ''}</span>
              {agrees === undefined ? null : <Badge tone={agrees ? 'success' : 'warning'}>{agrees ? 'Says the good answer' : 'Says something else'}</Badge>}
              {cited.has(passage.id) ? <Badge tone="outline">Cited</Badge> : null}
            </div>
            <p className="line-clamp-6 whitespace-pre-wrap">{passage.text}</p>
          </li>
        );
      })}
    </ol>
  );
}

/** What the assistant read, and what it missed that explains a failed answer. Each passage is shown once. */
export function ResultPassages({tested, behind}: {tested: NonNullable<Result['tested']>; behind: Result['cause_passages']}) {
  const cited = new Set(tested.citations.map((citation) => citation.id));
  const says = new Map(behind.map((passage) => [passage.id, passage.agrees]));
  const read = new Set(tested.passages.map((passage) => passage.id));
  const missed = behind.filter((passage) => !read.has(passage.id));
  return (
    <>
      <Section title="Passages the assistant read">
        {tested.passages.length ? <PassageList passages={tested.passages} cited={cited} says={says} />
          : <p className="text-sm text-muted">{tested.searched ? 'The search found nothing.' : 'The assistant did not search.'}</p>}
      </Section>
      {missed.length ? <Section title="Passages it missed"><PassageList passages={missed} cited={cited} says={says} /></Section> : null}
    </>
  );
}
