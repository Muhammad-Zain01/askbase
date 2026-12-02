import type {EvalResult} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {CASE_KIND_LABEL} from './case-review';
import {formatScore, metricInfo, metricState, scoreBand} from './metrics';
import {resultOutcome} from './report';
import {RetrievedPassages} from './retrieved-passages';

const BEHAVIOR_LABEL = {
  answer: 'Answered from the passages',
  conversation: 'Replied conversationally',
  insufficient_information: 'Said the documents do not cover it',
} as const;

function Scores({result}: {result: EvalResult}) {
  const entries = Object.entries(result.data.metrics ?? {});
  if (!entries.length) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-medium text-muted">Scores</h3>
      <ul className="space-y-2">
        {entries.map(([name, metric]) => {
          const state = metricState(metric);
          const info = metricInfo(name);
          return (
            <li key={name} className="rounded-md border border-border p-3 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{info.label}</span>
                {state.kind === 'scored' && name === 'expected_behavior' ? <Badge tone={state.value === 1 ? 'success' : 'danger'}>{state.value === 1 ? 'Passed' : 'Failed'}</Badge> : null}
                {state.kind === 'scored' && name !== 'expected_behavior' ? (
                  <>
                    <span className="tabular-nums">{formatScore(state.value)}</span>
                    <Badge tone={scoreBand(state.value)?.tone ?? 'neutral'}>{scoreBand(state.value)?.label}</Badge>
                  </>
                ) : null}
                {state.kind === 'not_applicable' ? <Badge tone="neutral">N/A</Badge> : null}
                {state.kind === 'error' ? <Badge tone="danger">Judge error · not a zero score</Badge> : null}
              </p>
              <p className="mt-1 text-xs text-muted">{info.question}</p>
              {state.kind === 'error' ? <p className="mt-1 text-xs text-danger">{state.message}</p> : null}
              {state.kind === 'not_applicable' && state.reason ? <p className="mt-1 text-xs text-muted">{state.reason}</p> : null}
              {state.kind === 'scored' && metric.reason ? <p className="mt-1 text-xs text-muted">Judge’s note: {metric.reason}</p> : null}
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
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {outcome === 'error' ? <Badge tone="danger">Error</Badge> : outcome === 'weak' ? <Badge tone="warning">Needs attention</Badge> : <Badge tone="success">OK</Badge>}
        <Badge tone="outline">{CASE_KIND_LABEL[item.kind]}</Badge>
      </div>
      <p className="text-base font-medium leading-relaxed">{item.question}</p>
      {result.data.error ? (
        <Alert tone="danger" title="This question could not be completed">
          {result.data.error}
        </Alert>
      ) : null}
      <section>
        <h3 className="mb-1 text-xs font-medium text-muted">{item.kind === 'answer' ? 'Expected answer' : 'Expected behavior'}</h3>
        <p className="whitespace-pre-wrap leading-relaxed">{item.reference_answer}</p>
      </section>
      {execution ? (
        <section>
          <h3 className="mb-1 text-xs font-medium text-muted">Actual answer</h3>
          <p className="whitespace-pre-wrap leading-relaxed">{execution.answer}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            {execution.kind ? <Badge tone="neutral">{BEHAVIOR_LABEL[execution.kind]}</Badge> : null}
            <span>
              {execution.model} · {(execution.latency_ms / 1000).toFixed(1)} s
            </span>
            {execution.fallback ? <Badge tone="warning">Fallback model used (asked for {execution.requested_model})</Badge> : null}
          </div>
        </section>
      ) : null}
      <Scores result={result} />
      {execution ? <RetrievedPassages execution={execution} evidence={item.evidence} /> : null}
    </div>
  );
}
