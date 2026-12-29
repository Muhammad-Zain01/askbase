import type {ExpectedTool, QuestionInput, Source} from '@/lib/api/evaluations';
import type {QuestionValues} from './question-fields';

/** The most questions one generation writes. */
export const MAX_GENERATED = 50;

/** A typed number of questions, or null when it is not one from 1 to 50. */
export function parseCount(text: string): number | null {
  const count = Number(text);
  return text.trim() && Number.isInteger(count) && count >= 1 && count <= MAX_GENERATED ? count : null;
}

/** What the form sends. A question the assistant should not know has no good answer and no sources. */
export function questionBody({question, expects, good_answer, sources}: QuestionValues): Omit<QuestionInput, 'status' | 'expected_tool'> {
  return expects === 'answer'
    ? {question: question.trim(), expects, good_answer: good_answer.trim() || null, sources}
    : {question: question.trim(), expects, good_answer: null, sources: []};
}

/** The expected tool with only the details that were filled in. The others are not checked. */
export function expectedToolBody(tool: ExpectedTool | null): QuestionInput['expected_tool'] {
  if (!tool) return null;
  const details = Object.entries(tool.details).map(([name, value]) => [name, value.trim()]).filter(([, value]) => value);
  return {key: tool.key, details: Object.fromEntries(details) as Record<string, string>};
}

/** Adds a drafted answer, unless the question changed or an answer was typed while it was being written. */
export function withDraft(values: QuestionValues, question: string, good_answer: string, sources: Source[]): QuestionValues {
  return values.question.trim() === question && !values.good_answer.trim() ? {...values, good_answer, sources} : values;
}

/** Whether a question says enough to be tested. */
export function canApprove(values: QuestionValues): boolean {
  const {question, expects, good_answer} = questionBody(values);
  return !!question && (expects === 'not_covered' || !!good_answer);
}
