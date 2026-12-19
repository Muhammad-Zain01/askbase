import {z} from 'zod';
import {ProviderIdSchema, type ProviderId} from './setup';
import {json, orgBase, request, requestNoContent} from './http';

// Evaluation data is stored by the backend as snapshots (a run keeps its own copy of the questions, settings and
// results), so these schemas keep the backend's snake_case names instead of converting them.

export const METRICS = ['context_precision', 'context_recall', 'faithfulness', 'factual_correctness'] as const;
export type MetricId = (typeof METRICS)[number];

const ConfigSchema = z.object({
  generator_provider: ProviderIdSchema,
  judge_provider: ProviderIdSchema,
  generator_model: z.string(),
  judge_model: z.string(),
  question_count: z.number(),
  metrics: z.array(z.enum(METRICS)),
  timeout: z.number(),
  retries: z.number(),
  concurrency: z.number(),
});
export type EvalSettings = z.infer<typeof ConfigSchema>;

const EvidenceSchema = z.object({
  text: z.string(), page: z.number().nullable(), chunk: z.number().nullable(),
  relevance: z.union([z.literal(1), z.literal(2)]).nullable().optional(),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

export const CaseSchema = z.object({
  id: z.string(),
  dataset_id: z.string(),
  question: z.string(),
  reference_answer: z.string(),
  evidence: z.array(EvidenceSchema),
  kind: z.enum(['answer', 'greeting', 'unanswerable']),
  review_status: z.enum(['pending', 'approved', 'rejected']),
});
export type EvalCase = z.infer<typeof CaseSchema>;
export type CaseKind = EvalCase['kind'];
export type ReviewStatus = EvalCase['review_status'];
export type CaseInput = Omit<EvalCase, 'id' | 'dataset_id'>;

/** One saved chunk of the document. A dataset keeps the chunks it was generated from, so quotes can be checked later. */
const PassageSchema = z.object({
  filename: z.string().optional(),
  page: z.number().nullable(),
  chunk: z.number(),
  text: z.string(),
  chunk_size: z.number().nullable().optional(),
  chunk_overlap: z.number().nullable().optional(),
});
export type Passage = z.infer<typeof PassageSchema>;

const UsageSchema = z.record(z.string(), z.number());
const SourceSchema = z.object({
  filename: z.string(),
  content_hash: z.string(),
  generation_usage: UsageSchema.nullable().optional(),
  generation_latency_ms: z.number().optional(),
});
const DatasetSchema = z.object({
  id: z.string(),
  document_id: z.string(),
  name: z.string(),
  revision: z.number(),
  status: z.enum(['queued', 'running', 'ready', 'failed']),
  created_at: z.string(),
  source: SourceSchema,
  config: ConfigSchema.partial({generator_provider: true, judge_provider: true}),
});
export type EvalDataset = z.infer<typeof DatasetSchema>;
/** A dataset's own page: the list leaves the (large) saved passages out. */
const DatasetDetailSchema = DatasetSchema.extend({source: SourceSchema.extend({passages: z.array(PassageSchema).default([])})});
export type EvalDatasetDetail = z.infer<typeof DatasetDetailSchema>;

const AggregateSchema = z.object({mean: z.number().nullable(), scored: z.number(), errors: z.number(), not_applicable: z.number()});
export type MetricAggregate = z.infer<typeof AggregateSchema>;

/** Everything that shaped a run's scores, frozen when it was queued. */
const RunConfigSchema = z.object({
    judge_provider: ProviderIdSchema,
    generators: z.array(z.object({provider: ProviderIdSchema, model: z.string()})),
    ranking: z.string().optional(),
    tools: z.string().optional(),
    evidence_bytes: z.number().optional(),
    max_calls: z.number().optional(),
    judge_model: z.string(),
    metrics: z.array(z.string()),
    timeout: z.number(),
    retries: z.number(),
    judge_max_tokens: z.number(),
    ragas_version: z.string(),
    prompt_hash: z.string(),
    /** A hash of the approved questions, so runs can tell whether they asked the same ones. */
    dataset_fingerprint: z.string(),
    /** What the run tested: `draft` or a version such as `v2`. */
    target: z.string(),
    /** What the tested target answered with, frozen when the run started. */
    rag: z.object({
      provider: ProviderIdSchema,
      embedding_profile: z.object({provider: ProviderIdSchema}),
      chat_model: z.string(),
      embedding_model: z.string(),
      chunk_size: z.number(),
      chunk_overlap: z.number(),
      top_k: z.number(),
      instructions: z.string(),
    }),
  });
export type RunConfig = z.infer<typeof RunConfigSchema>;

const CorpusEntrySchema = z.object({
  document_id: z.string().nullable(),
  index_version: z.string().nullable(),
  chunk_size: z.number(),
  chunk_overlap: z.number(),
});
export type CorpusEntry = z.infer<typeof CorpusEntrySchema>;

const RunSchema = z.object({
  id: z.string(),
  document_id: z.string(),
  dataset_id: z.string(),
  revision: z.number(),
  scope: z.enum(['library', 'document']),
  status: z.enum(['queued', 'running', 'completed', 'completed_with_errors', 'failed']),
  created_at: z.string(),
  config: RunConfigSchema,
  /** The chunks the run searched. Only on a run's own page, not in lists. */
  corpus: z.array(CorpusEntrySchema).optional(),
  /** The approved questions the run asked. Only on a run's own page. */
  cases: z.array(CaseSchema.omit({review_status: true}).extend({review_status: z.string()})).optional(),
  summary: z.object({
    metrics: z.record(z.string(), AggregateSchema).optional(),
    total: z.number().optional(),
    errors: z.number().optional(),
  }),
});
export type EvalRun = z.infer<typeof RunSchema>;
export type RunStatus = EvalRun['status'];

export const JobSchema = z.object({
  id: z.string(),
  kind: z.enum(['generate', 'evaluate']),
  target_id: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'failed']),
  completed: z.number(),
  total: z.number(),
  attempts: z.number(),
  error: z.string().nullable(),
  created_at: z.string(),
  finished_at: z.string().nullable().optional(),
});
export type EvalJob = z.infer<typeof JobSchema>;
export const JobOverviewSchema = JobSchema.extend({document_id: z.string().nullable(), document_name: z.string().nullable()});
export type EvalJobOverview = z.infer<typeof JobOverviewSchema>;

const MetricResultSchema = z.object({
  value: z.number().nullable(),
  status: z.enum(['scored', 'error', 'not_applicable']),
  reason: z.string().nullable(),
  /** The kind of failure, when the judge failed. */
  error_type: z.string().optional(),
  cutoff: z.number().int().positive().optional(),
  verdicts: z.array(z.object({
    statement: z.string(), supported: z.boolean(), reason: z.string(),
    comparison: z.enum(['reference_to_passages', 'answer_to_passages', 'answer_to_reference', 'reference_to_answer', 'passage_relevance']),
  })).optional(),
});
export type MetricResult = z.infer<typeof MetricResultSchema>;

const RetrievedPassageSchema = z.object({
  id: z.number(),
  text: z.string(),
  filename: z.string(),
  score: z.number(),
  page: z.number().nullable(),
  chunk: z.number().optional(),
  document_id: z.string().nullable().optional(),
});
export type RetrievedPassage = z.infer<typeof RetrievedPassageSchema>;

const ExecutionSchema = z.object({
  answer: z.string(),
  /** What the assistant decided to do: answer, chat, or say the documents do not cover it. */
  kind: z.enum(['answer', 'conversation', 'insufficient_information']).optional(),
  model: z.string(),
  latency_ms: z.number(),
  usage: z.record(z.string(), z.unknown()).nullable(),
  citations: z.array(z.object({id: z.number(), text: z.string(), filename: z.string()})),
  retrieved_contexts: z.array(RetrievedPassageSchema),
});
export type Execution = z.infer<typeof ExecutionSchema>;

export const ResultSchema = z.object({
  id: z.string(),
  run_id: z.string(),
  case_id: z.string(),
  status: z.string(),
  data: z.object({
    judge_usage: UsageSchema.nullable().optional(),
    judge_latency_ms: z.number().optional(),
    case: CaseSchema.omit({review_status: true}).extend({review_status: z.string()}),
    error: z.string().optional(),
    error_type: z.string().optional(),
    execution: ExecutionSchema.optional(),
    metrics: z.record(z.string(), MetricResultSchema).optional(),
  }),
});
export type EvalResult = z.infer<typeof ResultSchema>;

const IndexInfoSchema = z.object({
  document_id: z.string(),
  chunks: z.number(),
  chunk_settings: z.array(z.object({chunk_size: z.number(), chunk_overlap: z.number(), chunks: z.number()})),
});
export type IndexInfo = z.infer<typeof IndexInfoSchema>;

/** A question as listed on the Questions page: the case, plus the document it belongs to. */
export const QuestionSchema = CaseSchema.extend({
  document_id: z.string(),
  document_name: z.string().nullable(),
  dataset_created_at: z.string(),
});
export type EvalQuestion = z.infer<typeof QuestionSchema>;

const QuestionListSchema = z.object({
  items: z.array(QuestionSchema),
  /** How many questions match the filters, across all pages. */
  total: z.number(),
  /** Questions in each review state, for the chosen document (or all documents). */
  counts: z.object({pending: z.number(), approved: z.number(), rejected: z.number()}),
  /** Every document that has questions, with how many are approved. Never narrowed by the filters. */
  documents: z.array(z.object({document_id: z.string(), document_name: z.string().nullable(), total: z.number(), approved: z.number()})),
});
export type QuestionList = z.infer<typeof QuestionListSchema>;

export interface QuestionFilters {
  documentId: string;
  status: ReviewStatus | '';
  search: string;
  limit: number;
}

const base = (orgId: string) => `${orgBase(orgId)}/evaluations`;
const documentQuery = (id: string) => (id ? `?document_id=${encodeURIComponent(id)}` : '');
const path = (id: string) => encodeURIComponent(id);

export const listDatasets = (orgId: string, documentId = '', signal?: AbortSignal) => request(`${base(orgId)}/datasets${documentQuery(documentId)}`, {}, z.array(DatasetSchema), signal);
export const getDataset = (orgId: string, id: string, signal?: AbortSignal) => request(`${base(orgId)}/datasets/${path(id)}`, {}, DatasetDetailSchema, signal);
export const listCases = (orgId: string, datasetId: string, signal?: AbortSignal) => request(`${base(orgId)}/datasets/${path(datasetId)}/cases`, {}, z.array(CaseSchema), signal);
export function listQuestions(orgId: string, filters: QuestionFilters, signal?: AbortSignal) {
  const query = new URLSearchParams({limit: String(filters.limit)});
  if (filters.documentId) query.set('document_id', filters.documentId);
  if (filters.status) query.set('review_status', filters.status);
  if (filters.search.trim()) query.set('q', filters.search.trim());
  return request(`${base(orgId)}/cases?${query}`, {}, QuestionListSchema, signal);
}
/** The document text a hand-written question is checked against. */
export const getPassages = (orgId: string, documentId: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/passages?document_id=${encodeURIComponent(documentId)}`, {}, z.array(PassageSchema), signal);
export const addQuestion = (orgId: string, documentId: string, body: CaseInput) => request(`${base(orgId)}/cases`, json('POST', {...body, document_id: documentId}), CaseSchema);
export const deleteQuestion = (orgId: string, id: string) => requestNoContent(`${base(orgId)}/cases/${path(id)}`, {method: 'DELETE'});
export const listRuns = (orgId: string, documentId = '', signal?: AbortSignal) => request(`${base(orgId)}/runs${documentQuery(documentId)}`, {}, z.array(RunSchema), signal);
export const getRun = (orgId: string, id: string, signal?: AbortSignal) => request(`${base(orgId)}/runs/${path(id)}`, {}, RunSchema, signal);
export const deleteReport = (orgId: string, id: string) => requestNoContent(`${base(orgId)}/runs/${path(id)}`, {method: 'DELETE'});
export async function listResults(orgId: string, runId: string, signal?: AbortSignal) {
  const rows: EvalResult[] = [];
  const limit = 100;
  for (;;) {
    const query = new URLSearchParams({limit: String(limit), offset: String(rows.length)});
    const page = await request(`${base(orgId)}/runs/${path(runId)}/results?${query}`, {}, z.array(ResultSchema), signal);
    rows.push(...page);
    if (page.length < limit) return rows;
  }
}
export const getIndexInfo = (orgId: string, documentId: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/index?document_id=${encodeURIComponent(documentId)}`, {}, IndexInfoSchema, signal);
export const getEvalSettings = (orgId: string, signal?: AbortSignal) => request(`${base(orgId)}/settings`, {}, ConfigSchema, signal);
export const saveEvalSettings = (orgId: string, body: EvalSettings) => request(`${base(orgId)}/settings`, json('PATCH', body), ConfigSchema);
export const generateDataset = (orgId: string, document_id: string, question_count: number, generator_model?: string, generator_provider?: ProviderId) =>
  request(`${base(orgId)}/datasets`, json('POST', {document_id, question_count, generator_provider, ...(generator_model ? {generator_model} : {})}), z.object({dataset_id: z.string(), job_id: z.string()}));
/** Runs the approved questions of one document (across all its question sets), or of one set. */
export const startRun = (orgId: string, questions: {documentId: string} | {datasetId: string}, scope: EvalRun['scope'], target = 'draft') =>
  request(
    `${base(orgId)}/runs`,
    json('POST', {...('documentId' in questions ? {document_id: questions.documentId} : {dataset_id: questions.datasetId}), scope, target}),
    z.object({run_id: z.string(), job_id: z.string()}),
  );
export const saveCase = (orgId: string, item: EvalCase) => {
  const {id, dataset_id: _datasetId, ...body} = item;
  return request(`${base(orgId)}/cases/${path(id)}`, json('PATCH', body), CaseSchema);
};
export const addCase = (orgId: string, datasetId: string, body: CaseInput) => request(`${base(orgId)}/datasets/${path(datasetId)}/cases`, json('POST', body), CaseSchema);
export const getJob = (orgId: string, id: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/jobs/${path(id)}`, {}, JobSchema, signal);
