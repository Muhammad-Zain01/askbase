import {z} from 'zod';
import {ProviderIdSchema} from './setup';
import {json, orgBase, request, requestNoContent} from './http';

// A report keeps its own copy of the questions and settings, so these schemas keep the backend's snake_case names.

const ExpectsSchema = z.enum(['answer', 'not_covered']);
export type Expects = z.infer<typeof ExpectsSchema>;

/** The tool a correct reply uses, with the details it must send by name. */
const ExpectedToolSchema = z.object({key: z.string(), label: z.string(), details: z.record(z.string(), z.string())});
export type ExpectedTool = z.infer<typeof ExpectedToolSchema>;

const AskedQuestionSchema = z.object({
  question: z.string(),
  expects: ExpectsSchema,
  good_answer: z.string().nullable(),
  bad_answer: z.string().nullable(),
  expected_tool: ExpectedToolSchema.nullable(),
});

const SourceSchema = z.object({filename: z.string(), page: z.number().nullable(), quote: z.string()});
export type Source = z.infer<typeof SourceSchema>;

const QuestionStatusSchema = z.enum(['pending', 'approved']);
export type QuestionStatus = z.infer<typeof QuestionStatusSchema>;

const QuestionSchema = AskedQuestionSchema.extend({
  id: z.string(),
  sources: z.array(SourceSchema),
  origin: z.enum(['generated', 'conversation', 'written', 'agent']),
  status: QuestionStatusSchema,
  created_at: z.string(),
});
export type Question = z.infer<typeof QuestionSchema>;
export type QuestionInput = Pick<Question, 'question' | 'expects' | 'good_answer' | 'sources' | 'status'> & {
  /** The server adds the name of the tool. */
  expected_tool: Pick<ExpectedTool, 'key' | 'details'> | null;
};

const DraftSchema = z.object({good_answer: z.string().nullable(), sources: z.array(SourceSchema)});

const QuestionPageSchema = z.object({
  items: z.array(QuestionSchema),
  total: z.number(),
  counts: z.object({pending: z.number(), approved: z.number()}),
});

const RunSchema = z.object({
  id: z.string(),
  target: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'failed']),
  created_at: z.string(),
  judge: z.object({provider: ProviderIdSchema, model: z.string()}),
  total: z.number(),
  passed: z.number(),
  failed: z.number(),
  not_graded: z.number(),
  /** How many of those met a service that was down. Continue asks them again. */
  ask_again: z.number(),
});
export type Run = z.infer<typeof RunSchema>;

const VerdictSchema = z.enum(['passed', 'failed', 'not_graded']);
export type Verdict = z.infer<typeof VerdictSchema>;

/** Why an answer probably failed. See docs/SPEC.md for what each one means. */
const CauseSchema = z.enum(['answer', 'search', 'conflict', 'wrong', 'missing']);
export type Cause = z.infer<typeof CauseSchema>;

/** Why an answer failed. "replaced": AskBase could not show the model's reply. */
const ProblemSchema = z.enum(['missed', 'wrong', 'tool', 'replaced']);
export type Problem = z.infer<typeof ProblemSchema>;

const ResultLineSchema = z.object({
  question_id: z.string(),
  question: z.string(),
  /** The same in two runs only when the question and what it expects are the same. */
  fingerprint: z.string(),
  verdict: VerdictSchema,
  /** One line on what went wrong. Empty when it passed. */
  summary: z.string(),
  problems: z.array(ProblemSchema),
});
export type ResultLine = z.infer<typeof ResultLineSchema>;

const PassageSchema = z.object({
  id: z.number(), filename: z.string(), source_title: z.string().nullish(), source_url: z.string().nullish(), page: z.number().nullable(), text: z.string(),
});
export type Passage = z.infer<typeof PassageSchema>;

/** What a test does with a call of a tool: send it, or stop it and give the agent a practice reply. */
const ToolModeSchema = z.enum(['real', 'works', 'fails', 'reply']);
export type ToolMode = z.infer<typeof ToolModeSchema>;

/** One call the agent made. `returned` is what it read. */
const ToolUseSchema = z.object({
  key: z.string(), label: z.string(), mode: ToolModeSchema, sent: z.record(z.string(), z.unknown()), ok: z.boolean(), returned: z.string().nullable(),
});
export type ToolUse = z.infer<typeof ToolUseSchema>;

const ResultSchema = AskedQuestionSchema.extend({
  question_id: z.string(),
  verdict: VerdictSchema,
  summary: z.string(),
  problems: z.array(ProblemSchema),
  /** Null when it was not graded. */
  gap: z.object({right: z.array(z.string()), missed: z.array(z.string()), wrong: z.array(z.string()), made_up: z.array(z.string())}).nullable(),
  tool_check: z.object({
    problems: z.array(z.string()),
    details: z.array(z.object({label: z.string(), expected: z.string(), /** Null when it was left out. */ sent: z.string().nullable(), ok: z.boolean()})),
  }),
  warnings: z.array(z.string()),
  /** Null when it passed, or when no cause was found. */
  cause: CauseSchema.nullable(),
  /** What the documents say about the good answer: the passages that state it and those that say something else. */
  cause_passages: z.array(PassageSchema.extend({agrees: z.boolean()})),
  /** Null when the question could not be asked. */
  tested: z.object({
    /** What customers would see. */
    answer: z.string(),
    /** The model's own words, when AskBase replaced them. */
    original: z.string().nullable(),
    tools: z.array(ToolUseSchema),
    citations: z.array(PassageSchema),
    passages: z.array(PassageSchema),
    searched: z.boolean(),
  }).nullable(),
});
export type Result = z.infer<typeof ResultSchema>;

export const JobSchema = z.object({
  id: z.string(),
  kind: z.enum(['generate', 'evaluate']),
  /** The report of an evaluation. */
  target_id: z.string().nullable(),
  title: z.string(),
  status: z.enum(['queued', 'running', 'completed', 'failed']),
  completed: z.number(),
  total: z.number(),
  attempts: z.number(),
  error: z.string().nullable(),
  created_at: z.string(),
  finished_at: z.string().nullable(),
});
export type EvaluationJob = z.infer<typeof JobSchema>;

const ModelSchema = z.object({provider: ProviderIdSchema, model: z.string()});
export type EvaluationModel = z.infer<typeof ModelSchema>;

const ToolSettingSchema = z.object({
  key: z.string(),
  label: z.string(),
  app: z.string().nullable(),
  changes_data: z.boolean(),
  /** Empty for a tool that tests never use. */
  choices: z.array(ToolModeSchema),
  mode: ToolModeSchema.nullable(),
  reply: z.string().nullable(),
  /** It was on Real until its key, address or definition changed. */
  reset: z.boolean(),
  /** The details a question can expect. */
  fields: z.array(z.object({name: z.string(), label: z.string()})),
});
export type ToolSetting = z.infer<typeof ToolSettingSchema>;
export interface ToolSettingChange {mode: ToolMode; reply?: string; confirmed?: boolean}

/** The most questions an organization can have, so one request always lists them all. */
const MAX_QUESTIONS = 500;

const base = (orgId: string) => `${orgBase(orgId)}/evaluations`;
const questionPath = (orgId: string, id: string) => `${base(orgId)}/questions/${encodeURIComponent(id)}`;
const runPath = (orgId: string, id: string) => `${base(orgId)}/runs/${encodeURIComponent(id)}`;

export interface QuestionFilters {status: QuestionStatus | ''; search: string}

export function listQuestions(orgId: string, filters: QuestionFilters, signal?: AbortSignal) {
  const query = new URLSearchParams({limit: String(MAX_QUESTIONS)});
  if (filters.status) query.set('status', filters.status);
  if (filters.search) query.set('q', filters.search);
  return request(`${base(orgId)}/questions?${query}`, {}, QuestionPageSchema, signal);
}

export const addQuestion = (orgId: string, question: QuestionInput) =>
  request(`${base(orgId)}/questions`, json('POST', question), QuestionSchema);

export const saveQuestion = (orgId: string, id: string, question: QuestionInput) =>
  request(questionPath(orgId, id), json('PATCH', question), QuestionSchema);

export const deleteQuestion = (orgId: string, id: string) => requestNoContent(questionPath(orgId, id), {method: 'DELETE'});

/** Starts a job that writes questions from documents. They wait for review. */
export const generateQuestions = (orgId: string, documentIds: string[], count: number) =>
  request(`${base(orgId)}/questions/generate`, json('POST', {document_ids: documentIds, count}), z.object({job_id: z.string()}));

/** A good answer from the Draft with its sources, or none when the documents do not cover the question. Saves nothing. */
export const draftAnswer = (orgId: string, question: string) =>
  request(`${base(orgId)}/draft-answer`, json('POST', {question}), DraftSchema);

export const listRuns = (orgId: string, signal?: AbortSignal) => request(`${base(orgId)}/runs`, {}, z.array(RunSchema), signal);

export const getRun = (orgId: string, id: string, signal?: AbortSignal) => request(runPath(orgId, id), {}, RunSchema, signal);

export const startRun = (orgId: string, target: string) =>
  request(`${base(orgId)}/runs`, json('POST', {target}), z.object({run_id: z.string(), job_id: z.string()}));

export const deleteRun = (orgId: string, id: string) => requestNoContent(runPath(orgId, id), {method: 'DELETE'});

export const listResults = (orgId: string, runId: string, signal?: AbortSignal) =>
  request(`${runPath(orgId, runId)}/results`, {}, z.array(ResultLineSchema), signal);

export const getResult = (orgId: string, runId: string, questionId: string, signal?: AbortSignal) =>
  request(`${runPath(orgId, runId)}/results/${encodeURIComponent(questionId)}`, {}, ResultSchema, signal);

export const getEvaluationModel = (orgId: string, signal?: AbortSignal) => request(`${base(orgId)}/settings`, {}, ModelSchema, signal);

export const saveEvaluationModel = (orgId: string, choice: EvaluationModel) =>
  request(`${base(orgId)}/settings`, json('PATCH', choice), ModelSchema);

/** Every tool, or only those that the Draft or one version gives the agent. */
export const listToolSettings = (orgId: string, target?: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/tools${target ? `?target=${encodeURIComponent(target)}` : ''}`, {}, z.array(ToolSettingSchema), signal);

export const saveToolSetting = (orgId: string, key: string, change: ToolSettingChange) =>
  request(`${base(orgId)}/tools/${encodeURIComponent(key)}`, json('PUT', change), ToolSettingSchema);
