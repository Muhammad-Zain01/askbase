import {AnswerText} from '@/features/chat/answer-text';
import type {Result} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {VERDICT} from './labels';
import {LikelyCause} from './likely-cause';
import {ResultPassages} from './result-passages';
import {Section} from './section';
import {useResult} from './use-evaluation-data';

const box = 'rounded-xl bg-background px-4 py-3 text-sm';

function ResultDetails({result}: {result: Result}) {
  const {tested} = result;
  const {label, tone} = VERDICT[result.verdict];
  return (
    <div className="@container space-y-6">
      <div className="space-y-3">
        <p className="text-base font-semibold leading-snug">{result.question}</p>
        <Badge tone={tone} dot>{label}</Badge>
        <p className="text-sm">{result.reason}</p>
      </div>
      <div className="grid gap-4 @lg:grid-cols-2">
        <Section title="Good answer">
          <p className={`${box} whitespace-pre-wrap`}>{result.good_answer ?? 'It should say it doesn’t know.'}</p>
        </Section>
        {tested ? <Section title="New answer"><div className={box}><AnswerText content={tested.answer} /></div></Section> : null}
      </div>
      {result.bad_answer ? <Section title="Bad answer"><p className={`${box} whitespace-pre-wrap`}>{result.bad_answer}</p></Section> : null}
      {tested && result.cause ? <LikelyCause cause={result.cause} searched={tested.searched} /> : null}
      {tested ? <ResultPassages tested={tested} behind={result.cause_passages} /> : null}
    </div>
  );
}

/** One tested question: what a good answer says, what the assistant said, and why it passed or failed. */
export function ResultDrawer({runId, questionId, onClose}: {runId: string; questionId: string; onClose: () => void}) {
  const {data, error, loading} = useResult(runId, questionId);
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent title="Result" className="w-160">
        {loading ? <Skeleton className="h-64 rounded-xl" role="status" aria-label="Loading result" /> : null}
        {error && !data ? <Alert tone="danger">{error}</Alert> : null}
        {data ? <ResultDetails result={data} /> : null}
      </SheetContent>
    </Sheet>
  );
}
