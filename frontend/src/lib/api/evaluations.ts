import {z} from 'zod';
import {json, request, requestNoContent} from './http';

// Evaluation data is stored by the backend as snapshots (a run keeps its own copy of the questions, settings and
// results), so these schemas keep the backend's snake_case names instead of converting them.

export const METRICS = ['context_precision', 'context_recall', 'faithfulness', 'factual_correctness'] as const;
export type MetricId = (typeof METRICS)[number];

const ConfigSchema = z.object({
  generator_model: z.string(),
  judge_model: z.string(),
  question_count: z.number(),
  metrics: z.array(z.enum(METRICS)),
  timeout: z.number(),
  retries: z.number(),
  concurrency: z.number(),
});
export type EvalSettings = z.infer<typeof ConfigSchema>;

const EvidenceSchema = z.object({text: z.string(), page: z.number().nullable(), chunk: z.number().nullable()});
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
  config: ConfigSchema,
});
export type EvalDataset = z.infer<typeof DatasetSchema>;
/** A dataset's own page: the list leaves the (large) saved passages out. */
const DatasetDetailSchema = DatasetSchema.extend({source: SourceSchema.extend({passages: z.array(PassageSchema).default([])})});
export type EvalDatasetDetail = z.infer<typeof DatasetDetailSchema>;

const AggregateSchema = z.object({mean: z.number().nullable(), scored: z.number(), errors: z.number(), not_applicable: z.number()});
export type MetricAggregate = z.infer<typeof AggregateSchema>;

/** Everything that shaped a run's scores, frozen when it was queued. Old runs may lack newer keys. */
const RunConfigSchema = z
  .object({
    judge_model: z.string().optional(),
    generator_model: z.string().optional(),
    metrics: z.array(z.string()).optional(),
    timeout: z.number().optional(),
    retries: z.number().optional(),
    judge_max_tokens: z.number().optional(),
    ragas_version: z.string().optional(),
    embedding_model: z.string().optional(),
    top_k: z.number().optional(),
    prompt_hash: z.string().optional(),
    dataset_fingerprint: z.string().optional(),
    rag: z
      .object({
        effective_chat_model: z.string().optional(),
        chunk_size: z.number().optional(),
        chunk_overlap: z.number().optional(),
      })
      .passthrough()
      .optional(),
  })
  .passthrough();
export type RunConfig = z.infer<typeof RunConfigSchema>;

const CorpusEntrySchema = z.object({
  document_id: z.string().nullable(),
  index_version: z.string().nullable(),
  chunk_size: z.number().nullable(),
  chunk_overlap: z.number().nullable(),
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
  requested_model: z.string(),
  fallback: z.boolean(),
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
  chunk_settings: z.array(z.object({chunk_size: z.number().nullable(), chunk_overlap: z.number().nullable(), chunks: z.number()})),
  /** True when some chunks were indexed before chunk settings were recorded. */
  legacy: z.boolean(),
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

const base = '/api/evaluations';
const documentQuery = (id: string) => (id ? `?document_id=${encodeURIComponent(id)}` : '');
const path = (id: string) => encodeURIComponent(id);

export const listDatasets = (documentId = '', signal?: AbortSignal) => request(`${base}/datasets${documentQuery(documentId)}`, {}, z.array(DatasetSchema), signal);
export const getDataset = (id: string, signal?: AbortSignal) => request(`${base}/datasets/${path(id)}`, {}, DatasetDetailSchema, signal);
export const listCases = (datasetId: string, signal?: AbortSignal) => request(`${base}/datasets/${path(datasetId)}/cases`, {}, z.array(CaseSchema), signal);
export function listQuestions(filters: QuestionFilters, signal?: AbortSignal) {
  const query = new URLSearchParams({limit: String(filters.limit)});
  if (filters.documentId) query.set('document_id', filters.documentId);
  if (filters.status) query.set('review_status', filters.status);
  if (filters.search.trim()) query.set('q', filters.search.trim());
  return request(`${base}/cases?${query}`, {}, QuestionListSchema, signal);
}
/** The document text a hand-written question is checked against. */
export const getPassages = (documentId: string, signal?: AbortSignal) =>
  request(`${base}/passages?document_id=${encodeURIComponent(documentId)}`, {}, z.array(PassageSchema), signal);
export const addQuestion = (documentId: string, body: CaseInput) => request(`${base}/cases`, json('POST', {...body, document_id: documentId}), CaseSchema);
export const deleteQuestion = (id: string) => requestNoContent(`${base}/cases/${path(id)}`, {method: 'DELETE'});
export const listRuns = (documentId = '', signal?: AbortSignal) => request(`${base}/runs${documentQuery(documentId)}`, {}, z.array(RunSchema), signal);
export const getRun = (id: string, signal?: AbortSignal) => request(`${base}/runs/${path(id)}`, {}, RunSchema, signal);
export const deleteReport = (id: string) => requestNoContent(`${base}/runs/${path(id)}`, {method: 'DELETE'});
export const listResults = (runId: string, signal?: AbortSignal) => request(`${base}/runs/${path(runId)}/results`, {}, z.array(ResultSchema), signal);
export const getIndexInfo = (documentId: string, signal?: AbortSignal) =>
  request(`${base}/index?document_id=${encodeURIComponent(documentId)}`, {}, IndexInfoSchema, signal);
export const getEvalSettings = (signal?: AbortSignal) => request(`${base}/settings`, {}, ConfigSchema, signal);
export const saveEvalSettings = (body: EvalSettings) => request(`${base}/settings`, json('PATCH', body), ConfigSchema);
export const generateDataset = (document_id: string, question_count: number, generator_model?: string) =>
  request(`${base}/datasets`, json('POST', {document_id, question_count, ...(generator_model ? {generator_model} : {})}), z.object({dataset_id: z.string(), job_id: z.string()}));
/** Runs the approved questions of one document (across all its question sets), or of one set. */
export const startRun = (target: {documentId: string} | {datasetId: string}, scope: EvalRun['scope']) =>
  request(
    `${base}/runs`,
    json('POST', {...('documentId' in target ? {document_id: target.documentId} : {dataset_id: target.datasetId}), scope}),
    z.object({run_id: z.string(), job_id: z.string()}),
  );
export const saveCase = (item: EvalCase) => {
  const {id, dataset_id: _datasetId, ...body} = item;
  return request(`${base}/cases/${path(id)}`, json('PATCH', body), CaseSchema);
};
export const addCase = (datasetId: string, body: CaseInput) => request(`${base}/datasets/${path(datasetId)}/cases`, json('POST', body), CaseSchema);
export const retryJob = (id: string) => request(`${base}/jobs/${path(id)}/retry`, json('POST', {}), JobSchema);
