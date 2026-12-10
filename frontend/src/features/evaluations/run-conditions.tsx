import type {EvalResult, EvalRun} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {DescriptionList} from '@/ui/description-list';
import {InfoTip} from '@/ui/info-tip';
import {pluralize} from '@/lib/format';
import {targetLabel} from '@/features/releases/target';
import {describeIndex, runTotals} from './report';

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const tokenText = (count: number | null) => (count === null ? 'unavailable' : `${count.toLocaleString('en-US')} tokens`);

/** Everything that shaped these scores: what was asked, which models answered and judged, and how the index was built. */
export function RunConditions({run, results, documentName}: {run: EvalRun; results: EvalResult[]; documentName: string}) {
  const index = describeIndex(run);
  const totals = runTotals(results);
  const fallbacks = results.filter((r) => r.data.execution?.fallback).length;
  const questions = run.cases?.length ?? run.summary.total;
  const rag = run.config.rag;

  const items = [
    {label: 'Document', value: documentName},
    {label: 'Questions', value: `${questions === undefined ? '—' : pluralize(questions, 'question')} · version ${run.revision}`},
    {label: 'Tested', value: targetLabel(run.config.target)},
    {label: 'Searched', value: run.scope === 'library' ? 'The whole library (like the real chat)' : 'This document only'},
    {
      label: 'Answer model',
      value: (
        <>
          {rag.chat_model}
          {fallbacks ? <span className="text-warning"> · fell back to the default model for {pluralize(fallbacks, 'question')}</span> : null}
        </>
      ),
    },
    {label: 'Judge model', value: run.config.judge_model ?? 'Not recorded'},
    {label: 'Instructions', value: rag.instructions || 'None'},
    {label: 'Retrieval', value: `Top ${rag.top_k} passages · embeddings ${rag.embedding_model}`},
    {
      label: 'Document index',
      value: index?.actual.join('; ') || 'Not recorded',
    },
    {label: 'Ragas', value: run.config.ragas_version ?? 'Not recorded'},
    {label: 'Answering', value: `${seconds(totals.answerMs)} · ${tokenText(totals.answerTokens)}`},
    {label: 'Judging', value: `${seconds(totals.judgeMs)} · ${tokenText(totals.judgeTokens)}`},
  ];

  return (
    <section aria-label="How this report was produced" className="space-y-3">
      <div className="flex items-center gap-1.5">
        <h3 className="text-base font-semibold">How this report was produced</h3>
        <InfoTip label="token counts">
          <p>Token counts cover the answering and judging calls the provider reported, not embeddings, so they are not a full cost estimate.</p>
        </InfoTip>
      </div>
      {index?.mismatch ? (
        <Alert tone="warning" title="The saved chunk settings were not what was tested">
          When this run started, the draft was set to {index.saved}, but this document was still indexed as {index.actual.join(' and ')}, because it had not been indexed again yet.
          These scores describe the index shown.
        </Alert>
      ) : null}
      <DescriptionList items={items} className="rounded-lg border border-border bg-surface px-4 [&_dd]:whitespace-normal [&_dd]:break-words" />
    </section>
  );
}
