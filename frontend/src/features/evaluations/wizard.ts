// The rules for the "Generate questions" wizard, one set per step, so Next is only possible when the step is complete.
export const MAX_QUESTIONS = 50;

export interface GenerationDraft {
  documentId: string;
  /** As typed, so a half-typed number does not jump around. */
  count: string;
  model: string;
}

export type WizardStep = 'document' | 'questions' | 'review';
export const WIZARD_STEPS: {id: WizardStep; label: string}[] = [
  {id: 'document', label: 'Document'},
  {id: 'questions', label: 'Questions'},
  {id: 'review', label: 'Review'},
];

export const parseCount = (count: string): number | null => (/^\d+$/.test(count.trim()) ? Number(count.trim()) : null);

export function stepProblems(step: WizardStep, draft: GenerationDraft): string[] {
  const problems: string[] = [];
  if (step === 'document' && !draft.documentId) problems.push('Choose the document to write questions from.');
  if (step === 'questions') {
    const count = parseCount(draft.count);
    if (count === null || count < 1 || count > MAX_QUESTIONS) problems.push(`Enter a whole number of questions from 1 to ${MAX_QUESTIONS}.`);
    if (!draft.model || !draft.model.includes('/') || /\s/.test(draft.model)) problems.push('Choose the model that writes the questions.');
  }
  return problems;
}

/** Whether the whole wizard is complete. Used before the final Generate. */
export const draftProblems = (draft: GenerationDraft): string[] => [...stepProblems('document', draft), ...stepProblems('questions', draft)];

export const nextStep = (step: WizardStep): WizardStep => (step === 'document' ? 'questions' : 'review');
export const previousStep = (step: WizardStep): WizardStep => (step === 'review' ? 'questions' : 'document');

/** Start with one question per searchable passage, up to the workspace default. */
export function suggestedQuestions(passages: number, preferred: number) {
  return Math.max(1, Math.min(passages, preferred, MAX_QUESTIONS));
}
