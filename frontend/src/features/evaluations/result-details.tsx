import type {EvalResult} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {InfoTip} from '@/ui/info-tip';
import type {ReactNode} from 'react';
import {AnswerText} from '@/features/chat/answer-text';
import {CASE_KIND_LABEL} from './case-review';
import {formatScore, metricInfo, metricLabel, metricState, scoreBand} from './metrics';
import {resultOutcome} from './report';
import {RetrievedPassages} from './retrieved-passages';

const BEHAVIOR_LABEL = {
  answer: 'Answered from the passages',
  conversation: 'Replied conversationally',
  insufficient_information: 'Said the documents do not cover it',
} as const;

const VERDICT_COMPARISON = {
  reference_to_passages: 'Expected answer against retrieved passages',
  answer_to_passages: 'Actual answer against retrieved passages',
  answer_to_reference: 'Actual answer against expected answer',
  reference_to_answer: 'Expected answer against actual answer',
  passage_relevance: 'Passage usefulness',
} as const;

/** One labelled block of the drawer, divided from the next by a rule. */
function Section({title, aside, children}: {title: string; aside?: ReactNode; children: ReactNode}) {
  return (
    <section className="space-y-2 border-b border-border px-(--pad) py-3 last:border-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-muted">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Scores({result}: {result: EvalResult}) {
  const entries = Object.entries(result.data.metrics ?? {});
  if (!entries.length) return null;
  return (
    <Section title="Scores">
      <ul className="divide-y divide-border rounded-md border border-border">
        {entries.map(([name, metric]) => {
          const state = metricState(metric);
          const info = metricInfo(name);
          const label = metricLabel(name, metric.cutoff);
          return (
            <li key={name} className="px-3 py-2">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{label}</span>
                <InfoTip label={label}>
                  <p>{info.question}</p>
                  {state.kind === 'scored' && metric.reason ? (
                    <p className="text-muted">
                      <span className="font-medium text-fg">Judge’s note:</span> {metric.reason}
                    </p>
                  ) : null}
                </InfoTip>
                <span className="ml-auto flex items-center gap-2">
                  {state.kind === 'scored' && name === 'expected_behavior' ? <Badge dot tone={state.value === 1 ? 'success' : 'danger'}>{state.value === 1 ? 'Passed' : 'Failed'}</Badge> : null}
                  {state.kind === 'scored' && name !== 'expected_behavior' ? (
                    <>
                      <span className="font-medium tabular-nums">{formatScore(state.value)}</span>
                      <Badge tone={scoreBand(state.value)?.tone ?? 'neutral'}>{scoreBand(state.value)?.label}</Badge>
                    </>
                  ) : null}
                  {state.kind === 'not_applicable' ? <Badge tone="neutral">N/A</Badge> : null}
                  {state.kind === 'error' ? <Badge tone="danger">Judge error · not a zero score</Badge> : null}
                </span>
              </p>
              {state.kind === 'error' ? <p className="mt-1 text-xs text-danger">{state.message}</p> : null}
              {state.kind === 'not_applicable' && state.reason ? <p className="mt-1 text-xs text-muted">{state.reason}</p> : null}
              {metric.verdicts?.length ? (
                <details className="mt-1.5">
                  <summary className="focus-ring w-fit cursor-pointer rounded-sm text-xs font-medium underline decoration-fg/30 underline-offset-2 hover:decoration-fg">Judge verdicts ({metric.verdicts.length})</summary>
                  <ul className="mt-2 divide-y divide-border rounded-md border border-border bg-background">
                    {metric.verdicts.map((verdict, index) => (
                      <li key={index} className="space-y-1 px-3 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge dot tone={verdict.supported ? 'success' : 'warning'}>
                            {verdict.comparison === 'passage_relevance'
                              ? (verdict.supported ? 'Useful' : 'Not useful')
                              : (verdict.supported ? 'Supported' : 'Unsupported')}
                          </Badge>
                          <span className="text-2xs text-muted">{VERDICT_COMPARISON[verdict.comparison]}</span>
                        </div>
                        <p className="text-sm font-medium">{verdict.statement}</p>
                        <p className="text-xs text-muted">{verdict.reason}</p>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** One question's whole story: what was asked and expected, what the assistant answered, how it scored, what it retrieved. */
export function ResultDetails({result}: {result: EvalResult}) {
  const {case: item, execution} = result.data;
  const outcome = resultOutcome(result);
  return (
    <div className="text-sm">
      <Section title="Question" aside={
        <span className="flex items-center gap-1.5">
          {outcome === 'error' ? <Badge dot tone="danger">Error</Badge> : outcome === 'weak' ? <Badge dot tone="warning">Needs attention</Badge> : <Badge dot tone="success">OK</Badge>}
          <Badge tone="outline">{CASE_KIND_LABEL[item.kind]}</Badge>
        </span>
      }>
        <p className="text-base font-semibold leading-snug">{item.question}</p>
      </Section>
      {result.data.error ? (
        <div className="border-b border-border px-(--pad) py-3">
          <Alert tone="danger" title="This question could not be completed">
            {result.data.error}
          </Alert>
        </div>
      ) : null}
      <Section title={item.kind === 'answer' ? 'Reference answer' : 'Expected behavior'}>
        <p className="whitespace-pre-wrap rounded-md border border-border bg-background px-3 py-2 leading-relaxed">{item.reference_answer}</p>
      </Section>
      {execution ? (
        <Section
          title="Generated answer"
          aside={
            <span className="flex items-center gap-1.5 text-2xs text-muted">
              <span className="font-mono">{execution.model}</span>
              <span className="tabular-nums">{(execution.latency_ms / 1000).toFixed(1)} s</span>
              {execution.kind ? <InfoTip label="this answer"><p>{BEHAVIOR_LABEL[execution.kind]}</p></InfoTip> : null}
            </span>
          }
        >
          <div className="rounded-md border border-border px-3 py-2">
            <AnswerText content={execution.answer} />
          </div>
          {execution.fallback ? <Badge tone="warning">Fallback model used (asked for {execution.requested_model})</Badge> : null}
        </Section>
      ) : null}
      <Scores result={result} />
      {execution ? <RetrievedPassages execution={execution} evidence={item.evidence} /> : null}
    </div>
  );
}
