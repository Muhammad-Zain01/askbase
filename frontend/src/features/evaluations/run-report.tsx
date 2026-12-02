import {useState} from 'react';
import {Select} from '@/ui/select';
import {canCompare} from './comparison';
import type {EvalRun, EvalResult} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';

export function RunReport({run, results, otherRuns}: {run: EvalRun; results: EvalResult[]; otherRuns: EvalRun[]}) {
  const [baselineId, setBaselineId] = useState('none');
  const compatible = otherRuns.filter((other) => canCompare(run, other));
  const baseline = compatible.find((other) => other.id === baselineId);
  const indexSettings = [
    ...new Set(
      (run.corpus ?? []).map((p) =>
        p.chunk_size == null ? 'Unknown (legacy index)' : `${p.chunk_size} characters / ${p.chunk_overlap} overlap`,
      ),
    ),
  ];
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">Evaluation report</h2>
        <p className="text-sm text-muted">
          {new Date(run.created_at).toLocaleString()} · revision {run.revision} ·{' '}
          {run.scope === 'library' ? 'Entire library' : 'Selected document only'} · {run.status.replaceAll('_', ' ')}
        </p>
      </div>
      {indexSettings.length > 0 && <p className="text-xs text-muted">Actual indexed chunk settings: {indexSettings.join('; ')}</p>}
      {compatible.length > 0 && (
        <div className="space-y-2">
          <Select
            aria-label="Compare against report"
            value={baselineId}
            onValueChange={setBaselineId}
            options={[
              {value: 'none', label: 'No comparison'},
              ...compatible.map((r) => ({value: r.id, label: new Date(r.created_at).toLocaleString()})),
            ]}
          />
          <p className="text-xs text-muted">
            Only completed runs with the same dataset revision, scope and grading configuration are offered. Index and answer-model changes
            may explain score differences.
          </p>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Object.entries(run.summary.metrics ?? {}).map(([name, value]) => (
          <div key={name} className="rounded-lg border border-border bg-surface p-4">
            <p className="text-xs text-muted">{name.replaceAll('_', ' ')}</p>
            <p className="my-2 text-2xl font-semibold">{value.mean === null ? 'N/A' : value.mean.toFixed(2)}</p>
            {baseline && (
              <p className="mb-1 text-xs">
                Baseline: {baseline.summary.metrics?.[name]?.mean?.toFixed(2) ?? 'N/A'} · change:{' '}
                {value.mean != null && baseline.summary.metrics?.[name]?.mean != null
                  ? (value.mean - baseline.summary.metrics[name]!.mean!).toFixed(2)
                  : 'N/A'}
              </p>
            )}
            <p className="text-xs text-muted">
              {value.scored} scored · {value.errors} errors · {value.not_applicable} N/A
            </p>
          </div>
        ))}
      </div>
      <p className="text-sm text-muted">
        {run.summary.total ?? results.length} results · {run.summary.errors ?? 0} errors. Scores are model judgments; inspect individual
        answers and evidence.
      </p>
      <details className="rounded-lg border border-border p-3">
        <summary className="cursor-pointer text-sm">Saved configuration</summary>
        <pre className="mt-3 overflow-x-auto text-xs">{JSON.stringify(run.config, null, 2)}</pre>
      </details>
      {results.map((result) => (
        <details key={result.id} className="rounded-lg border border-border bg-surface p-4">
          <summary className="cursor-pointer text-sm font-medium">
            {result.data.case.question} <span className="text-xs text-muted">· {result.status}</span>
          </summary>
          <div className="mt-4 space-y-4 text-sm">
            {result.data.error && <Alert tone="danger">{result.data.error}</Alert>}
            <div>
              <p className="mb-1 text-xs font-medium text-muted">Expected answer</p>
              <p className="whitespace-pre-wrap">{result.data.case.reference_answer}</p>
            </div>
            {result.data.case.evidence.map((e, i) => (
              <blockquote key={i} className="border-l-2 border-border pl-3 text-xs text-muted">
                {e.text}
              </blockquote>
            ))}
            {result.data.execution && (
              <>
                <div>
                  <p className="mb-1 text-xs font-medium text-muted">Actual answer</p>
                  <p className="whitespace-pre-wrap">{result.data.execution.answer}</p>
                </div>
                <p className="text-xs text-muted">
                  {result.data.execution.model} · {result.data.execution.latency_ms} ms
                  {result.data.execution.fallback ? ' · fallback used' : ''}
                </p>
                <p className="text-xs text-muted">
                  Answer token usage: {result.data.execution.usage ? JSON.stringify(result.data.execution.usage) : 'unavailable'}
                </p>
              </>
            )}
            {result.data.judge_usage && (
              <p className="text-xs text-muted">
                Judge token usage: {JSON.stringify(result.data.judge_usage)} · {result.data.judge_latency_ms} ms
              </p>
            )}
            {Object.entries(result.data.metrics ?? {}).map(([name, metric]) => (
              <div key={name}>
                <span className="font-medium">{name.replaceAll('_', ' ')}: </span>
                {metric.status === 'error' ? 'Error' : metric.value === null ? 'N/A' : metric.value.toFixed(2)}
                {metric.reason && <p className="text-xs text-muted">{metric.reason}</p>}
              </div>
            ))}
            <details>
              <summary className="cursor-pointer text-xs">
                All retrieved passages ({result.data.execution?.retrieved_contexts.length ?? 0})
              </summary>
              <div className="mt-2 space-y-3">
                {result.data.execution?.retrieved_contexts.map((p, i) => (
                  <div key={i} className="rounded border border-border p-3">
                    <p className="mb-1 text-xs text-muted">
                      [{p.id}] {p.filename} {p.page ? `· page ${p.page}` : ''} · retrieval score {p.score.toFixed(3)}
                      {result.data.execution?.citations.some((c) => c.id === p.id) ? ' · cited in answer' : ''}
                    </p>
                    <p className="whitespace-pre-wrap text-xs">{p.text}</p>
                  </div>
                ))}
              </div>
            </details>
          </div>
        </details>
      ))}
      {!results.length && <Alert>Results appear here as the job completes each question.</Alert>}
    </div>
  );
}
