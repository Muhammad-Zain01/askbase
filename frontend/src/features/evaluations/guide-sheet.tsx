import {CircleHelp} from 'lucide-react';
import {useState} from 'react';
import {Button} from '@/ui/button';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Tooltip} from '@/ui/tooltip';
import {METRIC_INFO, METRIC_ORDER} from './metrics';

const heading = 'mb-2 text-xs font-medium text-muted';

const STEPS = [
  ['Pick a document', 'Choose a document that has been ingested. Its saved passages are what the questions are written from.'],
  ['Generate questions', 'A model writes questions from the passages. An evidence review checks the question and expected answer before saving it for approval.'],
  ['Review them', 'Check the question, expected answer and quotes before approving. Rate the relevant passages to measure how well they rank in retrieval.'],
  ['Run the approved questions', 'Each question goes through the same pipeline the chat uses: retrieve passages, then write an answer. A judge model then scores what happened.'],
  ['Read the report', 'Scores show where the system is strong or weak. Open any question to see the answer, the passages it retrieved, and why it scored as it did.'],
];

/** A short explanation of how evaluations work, for people meeting them for the first time. */
export function GuideSheet({disabled = false}: {disabled?: boolean}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open && !disabled} onOpenChange={setOpen}>
      <Tooltip label="How it works">
        <Button variant="ghost" size="icon" disabled={disabled} aria-label="How it works" onClick={() => setOpen(true)}>
          <CircleHelp aria-hidden />
        </Button>
      </Tooltip>
      <SheetContent title="How evaluations work" description="Measure your question-answering pipeline instead of guessing." className="w-[min(34rem,calc(100%-1rem))]">
        <div className="divide-y divide-border text-sm [&>section]:py-4 [&>section:first-child]:pt-0 [&>section:last-child]:pb-0">
          <section>
            <h3 className={heading}>The workflow</h3>
            <ol className="space-y-2.5">
              {STEPS.map(([title, body], index) => (
                <li key={title} className="flex gap-2.5">
                  <span className="mt-px grid size-5 shrink-0 place-items-center rounded-sm bg-fg/6 text-2xs font-semibold tabular-nums text-muted">{index + 1}</span>
                  <p>
                    <span className="font-medium">{title}.</span> <span className="text-muted">{body}</span>
                  </p>
                </li>
              ))}
            </ol>
          </section>

          <section>
            <h3 className={heading}>What the scores mean</h3>
            <p className="mb-2.5 text-muted">Scores run from 0 to 1, higher is better. They split a problem into the part that found the passages (retrieval) and the part that wrote the answer.</p>
            <dl className="divide-y divide-border rounded-md border border-border">
              {METRIC_ORDER.map((name) => {
                const info = METRIC_INFO[name];
                return (
                  <div key={name} className="px-3 py-2.5">
                    <dt className="font-medium">
                      {info.label} <span className="text-xs font-normal text-muted">· {info.about}</span>
                    </dt>
                    <dd className="mt-0.5 text-muted">{info.question}</dd>
                    <dd className="mt-0.5 text-xs text-muted">
                      <span className="font-medium text-fg">Low means:</span> {info.lowMeans}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>

          <section>
            <h3 className={heading}>Three things that are not a score</h3>
            <ul className="space-y-1.5 text-muted">
              <li>
                <span className="font-medium text-fg">N/A</span> means the metric does not apply, for example faithfulness for a question the assistant correctly declined.
              </li>
              <li>
                <span className="font-medium text-fg">Judge error</span> means the judge model failed to produce a score. It is never counted as 0, because nothing was measured. Run again to retry.
              </li>
              <li>
                <span className="font-medium text-fg">Averages</span> only include questions that were scored, so a report with errors averages fewer questions.
              </li>
            </ul>
          </section>

          <section>
            <h3 className={heading}>Good to know</h3>
            <ul className="list-disc space-y-1 pl-4 text-muted">
              <li>Judge scores can vary between runs. Recall@k, MRR@k and nDCG@k use your passage relevance labels and the order of retrieved results.</li>
              <li>Generating and scoring use paid model calls. Start with a handful of questions.</li>
              <li>Reports are saved snapshots. Editing questions later never changes an old report.</li>
              <li>Uploads are paused while a run is in progress, so the document index cannot change underneath it.</li>
            </ul>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
