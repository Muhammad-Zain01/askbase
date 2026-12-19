import type {EvalResult, EvalRun} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Card, CardHeader} from '@/ui/card';
import {DescriptionList} from '@/ui/description-list';
import {pluralize} from '@/lib/format';
import {targetLabel} from '@/features/versions/target';
import {describeIndex, runTotals} from './report';

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const tokenText = (count: number | null) => (count === null ? 'unavailable' : `${count.toLocaleString('en-US')} tokens`);

/** Everything that shaped these scores: what was asked, which models answered and judged, and how the index was built. */
export function RunConditions({run, results, documentName}: {run: EvalRun; results: EvalResult[]; documentName: string}) {
  const index = describeIndex(run);
  const totals = runTotals(results);
  const questions = run.cases?.length ?? run.summary.total;
  const rag = run.config.rag;

  const items = [
    {label: 'Document', value: documentName},
    {label: 'Questions', value: `${questions === undefined ? '—' : pluralize(questions, 'question')} · revision ${run.revision}`},
    {label: 'Question writers', value: run.config.generators.map(({provider, model}) => `${provider} · ${model}`).join(', ') || 'No recorded generator'},
    {label: 'Embedding provider', value: rag.embedding_profile.provider},
    {label: 'Tested', value: targetLabel(run.config.target)},
    {label: 'Answer provider', value: rag.provider ?? 'Not recorded'},
    {label: 'Judge provider', value: run.config.judge_provider},
    {label: 'Ranking', value: run.config.ranking === 'first_knowledge_query' ? 'First knowledge query' : 'Not recorded'},
    {label: 'Evidence budget', value: run.config.evidence_bytes ? `${run.config.evidence_bytes} bytes` : 'Not recorded'},
    {label: 'Tools', value: run.config.tools === 'knowledge_only' ? 'Knowledge only. No web or Custom API calls.' : 'Not recorded'},
    {label: 'Searched', value: run.scope === 'library' ? 'The whole library (like the real chat)' : 'This document only'},
    {
      label: 'Answer model',
      value: (
        <>
          <span className="font-mono text-xs">{rag.chat_model}</span>
        </>
      ),
    },
    {label: 'Judge model', value: run.config.judge_model ? <span className="font-mono text-xs">{run.config.judge_model}</span> : 'Not recorded'},
    {label: 'Instructions', value: rag.instructions || 'None'},
    {label: 'Retrieval', value: (
        <>
          Up to {rag.top_k} passages per search · <span className="font-mono text-xs">{rag.embedding_model}</span>
        </>
      ),
    },
    {
      label: 'Document index',
      value: index?.actual.join('; ') || 'Not recorded',
    },
    {label: 'Ragas', value: run.config.ragas_version ?? 'Not recorded'},
    {label: 'Answering', value: `${seconds(totals.answerMs)} · ${tokenText(totals.answerTokens)}`},
    {label: 'Judging', value: `${seconds(totals.judgeMs)} · ${tokenText(totals.judgeTokens)}`},
  ];

  const half = Math.ceil(items.length / 2);
  const listClass = 'px-(--pad) [&_dd]:whitespace-normal [&_dd]:break-words';

  return (
    <section aria-label="How this report was produced" className="space-y-3">
      {index?.mismatch ? (
        <Alert tone="warning" title="The saved chunk settings were not what was tested">
          When this run started, the draft was set to {index.saved}, but this document was still indexed as {index.actual.join(' and ')}, because it had not been indexed again yet.
          These scores describe the index shown.
        </Alert>
      ) : null}
      <Card>
        <CardHeader
          title="How this report was produced"
          info={<p>Token counts cover the answering and judging calls the provider reported, not embeddings, so they are not a full cost estimate.</p>}
        />
        <div className="grid md:grid-cols-2 md:divide-x md:divide-border">
          <DescriptionList items={items.slice(0, half)} className={listClass} />
          <DescriptionList items={items.slice(half)} className={listClass} />
        </div>
      </Card>
    </section>
  );
}

/** The conditions that matter at a glance, as one divided strip under the title. The full record is under "Run details". */
export function RunConditionsStrip({run}: {run: EvalRun}) {
  const rag = run.config.rag;
  const items = [
    {label: 'Target', value: targetLabel(run.config.target)},
    {label: 'Answer model', value: <span className="font-mono text-xs">{rag.chat_model}</span>},
    {label: 'Judge model', value: run.config.judge_model ? <span className="font-mono text-xs">{run.config.judge_model}</span> : 'Not recorded'},
    {label: 'Answer provider', value: rag.provider ?? 'Not recorded'},
    {label: 'Judge provider', value: run.config.judge_provider},
    {label: 'Ranking', value: run.config.ranking === 'first_knowledge_query' ? 'First knowledge query' : 'Not recorded'},
    {label: 'Evidence budget', value: run.config.evidence_bytes ? `${run.config.evidence_bytes} bytes` : 'Not recorded'},
    {label: 'Tools', value: run.config.tools === 'knowledge_only' ? 'Knowledge only. No web or Custom API calls.' : 'Not recorded'},
    {label: 'Searched', value: run.scope === 'library' ? 'Whole library' : 'This document'},
    {label: 'Settings', value: `Up to ${rag.top_k} passages per search · ${rag.chunk_size} characters each with ${rag.chunk_overlap} overlapping`},
  ];
  return (
    <dl aria-label="Run conditions" className="grid grid-cols-2 divide-border rounded-lg border border-border bg-surface sm:grid-cols-3 lg:grid-flow-col lg:auto-cols-fr lg:divide-x">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 px-3 py-2">
          <dt className="text-2xs text-muted">{item.label}</dt>
          <dd className="truncate text-sm">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
