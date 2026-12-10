import type {EvalResult} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {InfoTip} from '@/ui/info-tip';
import {AnswerText} from '@/features/chat/answer-text';
import {CASE_KIND_LABEL} from './case-review';
import {formatScore, metricInfo, metricState, scoreBand} from './metrics';
import {resultOutcome} from './report';
import {RetrievedPassages} from './retrieved-passages';

const BEHAVIOR_LABEL = {
  answer: 'Answered from the passages',
  conversation: 'Replied conversationally',
  insufficient_information: 'Said the documents do not cover it',
} as const;

const heading = 'text-2xs font-semibold uppercase tracking-wide text-muted';

function Scores({result}: {result: EvalResult}) {
  const entries = Object.entries(result.data.metrics ?? {});
  if (!entries.length) return null;
  return (
    <section className="space-y-2">
      <h3 className={heading}>Scores</h3>
      <ul className="divide-y divide-border rounded-md border border-border">
        {entries.map(([name, metric]) => {
          const state = metricState(metric);
          const info = metricInfo(name);
          return (
            <li key={name} className="px-4 py-3">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{info.label}</span>
                <InfoTip label={info.label}>
                  <p>{info.question}</p>
                  {state.kind === 'scored' && metric.reason ? (
                    <p className="text-muted">
                      <span className="font-medium text-fg">Judge’s note:</span> {metric.reason}
                    </p>
                  ) : null}
                </InfoTip>
                <span className="ml-auto flex items-center gap-2">
                  {state.kind === 'scored' && name === 'expected_behavior' ? <Badge tone={state.value === 1 ? 'success' : 'danger'}>{state.value === 1 ? 'Passed' : 'Failed'}</Badge> : null}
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
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One question's whole story: what was asked and expected, what the assistant answered, what it retrieved, how it scored. */
export function ResultDetails({result}: {result: EvalResult}) {
  const {case: item, execution} = result.data;
  const outcome = resultOutcome(result);
  return (
    <div className="space-y-6 text-sm">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {outcome === 'error' ? <Badge tone="danger">Error</Badge> : outcome === 'weak' ? <Badge tone="warning">Needs attention</Badge> : <Badge tone="success">OK</Badge>}
          <Badge tone="outline">{CASE_KIND_LABEL[item.kind]}</Badge>
        </div>
        <p className="text-base font-semibold leading-relaxed">{item.question}</p>
      </div>
      {result.data.error ? (
        <Alert tone="danger" title="This question could not be completed">
          {result.data.error}
        </Alert>
      ) : null}
      <section className="space-y-2">
        <h3 className={heading}>{item.kind === 'answer' ? 'Expected answer' : 'Expected behavior'}</h3>
        <p className="whitespace-pre-wrap rounded-md border border-border bg-background px-4 py-3 leading-relaxed">{item.reference_answer}</p>
      </section>
      {execution ? (
        <section className="space-y-2">
          <div className="flex items-center gap-1.5">
            <h3 className={heading}>Actual answer</h3>
            <InfoTip label="this answer">
              <p>
                {execution.model} · {(execution.latency_ms / 1000).toFixed(1)} s
              </p>
              {execution.kind ? <p className="text-muted">{BEHAVIOR_LABEL[execution.kind]}</p> : null}
            </InfoTip>
          </div>
          <div className="rounded-md border border-border px-4 py-3">
            <AnswerText content={execution.answer} />
          </div>
          {execution.fallback ? <Badge tone="warning">Fallback model used (asked for {execution.requested_model})</Badge> : null}
        </section>
      ) : null}
      <Scores result={result} />
      {execution ? <RetrievedPassages execution={execution} evidence={item.evidence} /> : null}
    </div>
  );
}
