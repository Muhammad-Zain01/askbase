import {useState} from 'react';
import {Trash2} from 'lucide-react';
import type {Question, QuestionInput, QuestionStatus} from '@/lib/api/evaluations';
import {errorMessage} from '@/lib/api/http';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Sheet, SheetContent} from '@/ui/sheet';
import {DeleteEvaluationDialog} from './delete-evaluation-dialog';
import {ExpectedFields, QuestionField, type QuestionValues} from './question-fields';
import {canApprove, questionBody} from './question-values';
import {Section} from './section';

const NEW: QuestionValues = {question: '', expects: 'answer', good_answer: '', sources: []};

/** Writes a new question, or reviews and edits a saved one. */
export function QuestionDrawer({question, onSave, onDelete, onClose}: {
  /** Null for a new question. */
  question: Question | null;
  onSave: (body: QuestionInput) => Promise<void>;
  onDelete: (question: Question) => Promise<void>;
  onClose: () => void;
}) {
  const saved: QuestionValues = question ? {...question, good_answer: question.good_answer ?? ''} : NEW;
  const [values, setValues] = useState(saved);
  const [saving, setSaving] = useState<QuestionStatus | null>(null);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const approved = question?.status === 'approved';
  const changed = JSON.stringify(questionBody(values)) !== JSON.stringify(questionBody(saved));

  const save = async (status: QuestionStatus) => {
    setSaving(status);
    setError('');
    try {
      await onSave({...questionBody(values), status});
    } catch (caught) {
      setError(errorMessage(caught));
      setSaving(null);
    }
  };

  return (
    <Sheet open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <SheetContent
        title={question ? 'Question' : 'Add a question'}
        closeDisabled={!!saving}
        footer={
          <>
            {question ? (
              <Button variant="ghost" size="icon-sm" className="mr-auto text-danger" aria-label="Delete question" disabled={!!saving} onClick={() => setDeleting(true)}>
                <Trash2 aria-hidden />
              </Button>
            ) : null}
            <Button variant="outline" loading={saving === 'pending'} disabled={!!saving || !values.question.trim() || (!approved && !changed)} onClick={() => void save('pending')}>
              {approved ? 'Remove approval' : 'Save for review'}
            </Button>
            <Button loading={saving === 'approved'} disabled={!!saving || !canApprove(values) || (approved && !changed)} onClick={() => void save('approved')}>
              {approved ? 'Save' : 'Approve'}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <QuestionField values={values} onChange={setValues} />
          <ExpectedFields values={values} onChange={setValues} />
          {question?.bad_answer ? <Section title="Bad answer"><p className="whitespace-pre-wrap text-sm">{question.bad_answer}</p></Section> : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}
        </div>
        {question && deleting ? (
          <DeleteEvaluationDialog kind="question" label={question.question} onDelete={() => onDelete(question)} onClose={() => setDeleting(false)} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
