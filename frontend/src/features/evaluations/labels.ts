import type {Cause, Problem, Question, Run, ToolMode, ToolSetting, Verdict} from '@/lib/api/evaluations';
import type {BadgeTone} from '@/ui/badge';
import type {Change} from './compare';

interface Label {label: string; tone: BadgeTone}

export const ORIGIN: Record<Question['origin'], string> = {
  generated: 'Generated', conversation: 'Conversation', written: 'Written', agent: 'Agent',
};

export const VERDICT: Record<Verdict, Label> = {
  passed: {label: 'Passed', tone: 'success'},
  failed: {label: 'Failed', tone: 'danger'},
  not_graded: {label: 'Not graded', tone: 'warning'},
};

export const CHANGE: Record<Change, Label> = {
  broke: {label: 'Broke', tone: 'danger'},
  fixed: {label: 'Fixed', tone: 'success'},
};

export const PROBLEM: Record<Problem, string> = {
  missed: 'Missed something', wrong: 'Got something wrong', tool: 'Wrong tool', replaced: 'Reply replaced',
};

export const MODE: Record<ToolMode, string> = {
  real: 'Real', works: 'Practice: works', fails: 'Practice: fails', reply: 'Practice: my reply',
};

interface NextStep {label: string; to: string; admin?: boolean}
const ANSWER_SETTINGS: NextStep = {label: 'Edit answer settings', to: '/channels#answers', admin: true};
const KNOWLEDGE: NextStep = {label: 'Open Knowledge', to: '/knowledge'};

/** Why documents led to a wrong answer and where a person fixes it. */
export const CAUSE: Record<Cause, {text: string; next: NextStep}> = {
  answer: {text: 'It had the information but answered wrong.', next: ANSWER_SETTINGS},
  search: {text: 'The information exists but was not found.', next: ANSWER_SETTINGS},
  conflict: {text: 'Your documents disagree.', next: KNOWLEDGE},
  wrong: {text: 'Your documents say something else.', next: KNOWLEDGE},
  missing: {text: 'Your documents do not say this.', next: {label: 'Add knowledge', to: '/knowledge'}},
};

export const RUN_STATUS: Record<Run['status'], Label> = {
  queued: {label: 'Queued', tone: 'neutral'},
  running: {label: 'Running', tone: 'primary'},
  completed: {label: 'Completed', tone: 'success'},
  failed: {label: 'Stopped', tone: 'danger'},
};

/** Where a question stands. One that expects an answer cannot be approved before it has a good one. */
export function questionState(question: Pick<Question, 'status' | 'expects' | 'good_answer'>): Label {
  if (question.status === 'approved') return {label: 'Approved', tone: 'success'};
  if (question.expects === 'answer' && !question.good_answer) return {label: 'Needs a good answer', tone: 'warning'};
  return {label: 'To review', tone: 'neutral'};
}

/** "18 of 20 passed", or how far a run is. */
export function runSummary(run: Run): string {
  if (run.status !== 'queued' && run.status !== 'running') return `${run.passed} of ${run.total} passed`;
  return `${run.passed + run.failed + run.not_graded} of ${run.total} tested`;
}

/** What a run costs money for. */
export const paidFor = (tools: ToolSetting[]) =>
  tools.some((tool) => tool.key.startsWith('web.') && tool.mode === 'real') ? 'Model calls and web tools are paid.' : 'Model calls are paid.';
