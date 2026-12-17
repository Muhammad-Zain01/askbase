import type {EvalRun, RunConfig} from '@/lib/api/evaluations';

/** A run's config as the backend records it, with `changes` applied. `rag` changes merge into the default pipeline. */
export const runConfig = ({rag, ...changes}: Partial<Omit<RunConfig, 'rag'>> & {rag?: Partial<RunConfig['rag']>} = {}): RunConfig => ({
  judge_provider: 'openrouter', generators: [], ranking: 'first_knowledge_query', judge_model: 'test/judge', metrics: ['faithfulness'], ragas_version: '0.4.4', judge_max_tokens: 8192, timeout: 60, retries: 2,
  prompt_hash: 'abcdef0123456789', dataset_fingerprint: 'questions-1', target: 'draft',
  ...changes,
  rag: {provider: 'openrouter', embedding_profile: {provider: 'openrouter'}, chat_model: 'test/model', embedding_model: 'test/embed', chunk_size: 1000, chunk_overlap: 150, top_k: 5, instructions: '', ...rag},
});

export const evalRun = (changes: Partial<EvalRun> = {}): EvalRun => ({
  id: 'a', dataset_id: 'ds', document_id: 'doc', revision: 2, scope: 'library', status: 'completed', created_at: 'now', summary: {},
  config: runConfig(), ...changes,
});
