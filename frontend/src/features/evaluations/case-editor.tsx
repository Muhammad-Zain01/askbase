import {useState} from 'react';
import {CircleAlert, CircleCheck, FileSearch, Plus, Trash2} from 'lucide-react';
import {errorMessage} from '@/lib/api/http';
import type {CaseInput, CaseKind, Passage} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Textarea} from '@/ui/textarea';
import {approvalProblems, behaviorTemplate, CASE_KIND_LABEL, checkEvidence} from './case-review';
import {PassagePickerSheet} from './passage-sheets';

const KIND_OPTIONS = (Object.keys(CASE_KIND_LABEL) as CaseKind[]).map((value) => ({value, label: CASE_KIND_LABEL[value]}));
const KIND_HINT: Record<CaseKind, string> = {
  answer: 'The answer is in the document. Scored on retrieval and on the quality of the answer.',
  greeting: 'Small talk. Passes if the assistant replies kindly without citing documents.',
  unanswerable: 'The document does not contain the answer. Passes if the assistant says so without citing anything.',
};
const RELEVANCE_OPTIONS = [
  {value: 'unrated', label: 'Unrated'},
  {value: '1', label: 'Partial'},
  {value: '2', label: 'Direct'},
];

interface CaseEditorProps {
  /** The values to start from: a saved question, a template, or nothing for a blank manual question. */
  initial: CaseInput;
  passages: Passage[];
  title: string;
  onSave: (body: CaseInput) => Promise<void>;
  onCancel: () => void;
}

/** Edit a question, or write a new one, inside a drawer. It checks every quote against the document as you type. */
export function CaseEditor({initial, passages, title, onSave, onCancel}: CaseEditorProps) {
  const [draft, setDraft] = useState<CaseInput>(initial);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState<CaseInput['review_status'] | null>(null);
  const [error, setError] = useState('');
  const problems = approvalProblems(draft, passages);
  const isAnswer = draft.kind === 'answer';
  const change = (patch: Partial<CaseInput>) => setDraft((current) => ({...current, ...patch}));
  const changeQuestion = (patch: Pick<Partial<CaseInput>, 'question' | 'reference_answer'>) => setDraft((current) => ({
    ...current, ...patch, evidence: current.evidence.map((quote) => ({...quote, relevance: null})),
  }));

  const save = async (review_status: CaseInput['review_status']) => {
    setSaving(review_status);
    setError('');
    try {
      await onSave({...draft, review_status, evidence: isAnswer ? draft.evidence : []});
    } catch (caught) {
      setError(errorMessage(caught));
      setSaving(null);
    }
  };

  const section = 'space-y-3 py-4 first:pt-0';
  return (
    <section className="divide-y divide-border" aria-label={title}>
      <div className={section}>
        <Field label="Question">{(props) => <Textarea {...props} maxLength={1000} value={draft.question} onChange={(event) => changeQuestion({question: event.target.value})} className="min-h-0" />}</Field>
        <Field label="Question type" info={KIND_HINT[draft.kind]}>
          {(props) => <Select {...props} value={draft.kind} onValueChange={(kind) => change({kind: kind as CaseKind, ...behaviorTemplate(kind as CaseKind, draft)})} options={KIND_OPTIONS} />}
        </Field>
      </div>
      <div className={section}>
        <Field label={isAnswer ? 'Expected answer' : 'Expected behavior'} info={isAnswer ? 'What a correct answer should say. The judge compares the real answer with this.' : undefined}>
          {(props) => <Textarea {...props} maxLength={8000} value={draft.reference_answer} onChange={(event) => changeQuestion({reference_answer: event.target.value})} className="min-h-0" />}
        </Field>
      </div>

      {isAnswer ? (
        <div className={section}>
          <div>
            <h4 className="text-xs font-medium text-muted">Supporting quotes</h4>
            <p className="mt-0.5 text-xs text-muted">
              Passages of the document that contain the answer. Each must appear in the document before this question can be approved.
              {draft.evidence.length ? ' Rate them for retrieval scores, and include other passages that also support the answer.' : ''}
            </p>
          </div>
          {draft.evidence.map((item, index) => {
            const check = checkEvidence(item, passages);
            return (
              <div key={index} className="space-y-2 rounded-md border border-border p-2.5">
                <Textarea
                  aria-label={`Supporting quote ${index + 1}`}
                  rows={3}
                  value={item.text}
                  onChange={(event) => change({evidence: draft.evidence.map((value, at) => (at === index ? {...value, text: event.target.value, relevance: null} : value))})}
                  className="min-h-0 text-xs"
                />
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {check.state === 'verified' ? (
                    <>
                      <span className="inline-flex items-center gap-1 text-success">
                        <CircleCheck className="size-3.5" aria-hidden />
                        Found in the document
                      </span>
                      <Segmented
                        size="sm"
                        aria-label={`Passage relevance for quote ${index + 1}`}
                        value={item.relevance ? String(item.relevance) : 'unrated'}
                        options={RELEVANCE_OPTIONS}
                        onValueChange={(grade) => change({evidence: draft.evidence.map((value, at) => at === index ? {
                          ...value, page: check.passage.page, chunk: check.passage.chunk,
                          relevance: grade === '2' ? 2 : grade === '1' ? 1 : null,
                        } : value)})}
                      />
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-danger">
                      <CircleAlert className="size-3.5" aria-hidden />
                      {check.state === 'empty' ? 'Write or paste a quote' : 'Not found in the document'}
                    </span>
                  )}
                  <Button size="xs" variant="ghost" className="ml-auto" onClick={() => change({evidence: draft.evidence.filter((_, at) => at !== index)})}>
                    <Trash2 aria-hidden />
                    Remove
                  </Button>
                </div>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setPicking(true)}>
              <FileSearch aria-hidden />
              Choose from the document
            </Button>
            <Button size="sm" variant="ghost" onClick={() => change({evidence: [...draft.evidence, {text: '', page: null, chunk: null}]})}>
              <Plus aria-hidden />
              Paste a quote
            </Button>
          </div>
        </div>
      ) : null}

      {problems.length || error ? (
        <div className={section}>
          {problems.length ? (
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted" aria-label="Before this can be approved">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </div>
      ) : null}

      <div className="sticky bottom-0 -mx-(--pad) -mb-(--pad) flex flex-wrap justify-end gap-2 border-t border-border bg-surface-alt px-(--pad) py-2.5">
        <Button variant="ghost" onClick={onCancel} disabled={saving !== null}>
          Cancel
        </Button>
        <Button variant="outline" onClick={() => void save('pending')} loading={saving === 'pending'} disabled={saving !== null || !draft.question.trim() || !draft.reference_answer.trim()}>
          Save without approving
        </Button>
        <Button onClick={() => void save('approved')} loading={saving === 'approved'} disabled={saving !== null || problems.length > 0}>
          Save and approve
        </Button>
      </div>

      <PassagePickerSheet
        open={picking}
        passages={passages}
        onClose={() => setPicking(false)}
        onPick={(passage) => change({evidence: [...draft.evidence, {text: passage.text, page: passage.page, chunk: passage.chunk}]})}
      />
    </section>
  );
}
