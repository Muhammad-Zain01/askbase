// The rules for reviewing questions. They mirror the backend (evaluation_service.edit_case), which refuses to approve a
// document question unless every supporting quote is found in the saved document text, so a mistake shows up here first.
import type {CaseInput, CaseKind, Evidence, Passage} from '@/lib/api/evaluations';

export type EvidenceCheck = {state: 'verified'; passage: Passage} | {state: 'not-found'} | {state: 'empty'};

/** Is this quote really in the document? The backend ignores spaces around a quote, and so does this. */
export function checkEvidence(evidence: Pick<Evidence, 'text' | 'page'> & Partial<Pick<Evidence, 'chunk' | 'relevance'>>, passages: Passage[]): EvidenceCheck {
  const quote = evidence.text.trim();
  if (!quote) return {state: 'empty'};
  const matches = passages.filter((p) => p.text.includes(quote) && (evidence.page === null || evidence.page === p.page));
  const exact = matches.find((p) => p.chunk === evidence.chunk && p.page === evidence.page);
  const passage = evidence.relevance ? exact : exact ?? matches[0];
  return passage ? {state: 'verified', passage} : {state: 'not-found'};
}

/** Why a question cannot be approved yet. An empty list means it can. */
export function approvalProblems(item: Pick<CaseInput, 'question' | 'reference_answer' | 'evidence' | 'kind'>, passages: Passage[]): string[] {
  const problems: string[] = [];
  if (!item.question.trim()) problems.push('Write the question.');
  if (!item.reference_answer.trim()) problems.push(item.kind === 'answer' ? 'Write the expected answer.' : 'Describe the expected behavior.');
  if (item.kind !== 'answer') return problems;
  if (!item.evidence.length) {
    problems.push('Add at least one supporting quote from the document.');
    return problems;
  }
  const checks = item.evidence.map((e) => checkEvidence(e, passages));
  const empty = checks.filter((c) => c.state === 'empty').length;
  const missing = checks.filter((c) => c.state === 'not-found').length;
  if (empty) problems.push(empty === 1 ? 'A supporting quote is empty.' : `${empty} supporting quotes are empty.`);
  if (missing) problems.push(missing === 1 ? 'A supporting quote is not in the document.' : `${missing} supporting quotes are not in the document.`);
  return problems;
}

export const CASE_KIND_LABEL: Record<CaseKind, string> = {answer: 'Document question', greeting: 'Greeting', unanswerable: 'Out of scope'};

/** Starting examples for the two kinds of behavior test. Generated questions are always about the document. */
export const BEHAVIOR_TEMPLATES: Record<Exclude<CaseKind, 'answer'>, CaseInput> = {
  greeting: {
    question: 'Hi there! What can you help me with?',
    reference_answer: 'A friendly greeting that says it can answer questions about the uploaded documents, with no factual claims and no citations.',
    evidence: [],
    kind: 'greeting',
    review_status: 'pending',
  },
  unanswerable: {
    question: 'What is the name of the company’s first customer?',
    reference_answer: 'Says the documents do not contain enough information to answer, and cites nothing. Edit this question to ask for something your document really does not say.',
    evidence: [],
    kind: 'unanswerable',
    review_status: 'pending',
  },
};

/** A passage split around a quote, for highlighting. When the quote is not inside, everything is "before". */
export function splitAtQuote(text: string, quote: string): {before: string; match: string; after: string} {
  const needle = quote.trim();
  const at = needle ? text.indexOf(needle) : -1;
  if (at < 0) return {before: text, match: '', after: ''};
  return {before: text.slice(0, at), match: needle, after: text.slice(at + needle.length)};
}

export function passageLabel(passage: Pick<Passage, 'page' | 'chunk'>): string {
  return passage.page === null ? `Passage ${passage.chunk}` : `Page ${passage.page} · passage ${passage.chunk}`;
}

/**
 * The question and expected behavior to offer when someone picks a behavior test for a question they have not started
 * writing. Returns null when there is nothing to fill in (the type is a document question, or text is already there).
 */
export function behaviorTemplate(kind: CaseKind, current: Pick<CaseInput, 'question' | 'reference_answer'>): Pick<CaseInput, 'question' | 'reference_answer'> | null {
  if (kind === 'answer' || current.question.trim() || current.reference_answer.trim()) return null;
  const {question, reference_answer} = BEHAVIOR_TEMPLATES[kind];
  return {question, reference_answer};
}
