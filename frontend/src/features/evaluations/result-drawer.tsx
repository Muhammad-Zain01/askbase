import {AnswerText} from '@/features/chat/answer-text';
import type {Result} from '@/lib/api/evaluations';
import {Accordion, AccordionItem} from '@/ui/accordion';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {HowToFix} from './how-to-fix';
import {VERDICT} from './labels';
import {ResultGap} from './result-gap';
import {ResultPassages} from './result-passages';
import {ExpectedDetails, ToolsUsed} from './result-tools';
import {Section} from './section';
import {useResult} from './use-evaluation-data';

const box = 'rounded-xl bg-background px-4 py-3 text-sm';

function Text({title, children}: {title: string; children: string}) {
  return <Section title={title}><p className={`${box} whitespace-pre-wrap wrap-anywhere`}>{children}</p></Section>;
}

export function ResultDetails({result}: {result: Result}) {
  const {tested, gap, tool_check: tool} = result;
  const {label, tone} = VERDICT[result.verdict];
  const replies = tested?.tools.filter((call) => call.returned) ?? [];
  return (
    <div className="@container space-y-6">
      <div className="space-y-3">
        <p className="text-base font-semibold leading-snug">{result.question}</p>
        <Badge tone={tone} dot>{label}</Badge>
      </div>
      {result.verdict === 'not_graded' ? <Alert tone="warning">{result.summary}</Alert> : null}
      <div className="grid gap-4 @lg:grid-cols-2">
        <Text title="Good answer">{result.good_answer ?? 'It should say it doesn’t know.'}</Text>
        {tested ? <Section title={tested.original === null ? 'Agent’s answer' : 'Customers would see'}><div className={box}><AnswerText content={tested.answer} /></div></Section> : null}
      </div>
      {tested && tested.original !== null ? <Text title="The model wrote">{tested.original || 'Nothing'}</Text> : null}
      {gap ? <ResultGap gap={gap} tool={tool.problems} /> : null}
      {result.warnings.map((warning) => <Alert key={warning} tone="warning">{warning}</Alert>)}
      {result.expected_tool ? <ExpectedDetails label={result.expected_tool.label} details={tool.details} /> : null}
      {tested ? <ToolsUsed tools={tested.tools} /> : null}
      <HowToFix result={result} />
      {result.bad_answer ? <Text title="Bad answer">{result.bad_answer}</Text> : null}
      {tested && (tested.searched || replies.length) ? (
        <Accordion>
          <AccordionItem title="Show sources">
            <div className="space-y-6">
              {tested.searched ? <ResultPassages tested={tested} behind={result.cause_passages} /> : null}
              {replies.map((call, index) => <Text key={index} title={`${call.label} returned`}>{call.returned ?? ''}</Text>)}
            </div>
          </AccordionItem>
        </Accordion>
      ) : null}
    </div>
  );
}

/** One tested question: what a good answer says, what the agent said and did, and why it passed or failed. */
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
