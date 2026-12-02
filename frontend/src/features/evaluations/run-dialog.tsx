import {useState} from 'react';
import {Play} from 'lucide-react';
import {errorMessage} from '@/lib/api/http';
import type {EvalRun, QuestionList} from '@/lib/api/evaluations';
import {pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';
import {Field} from '@/ui/input';
import {Select} from '@/ui/select';

const SCOPES: {value: EvalRun['scope']; label: string; hint: string}[] = [
  {value: 'library', label: 'Whole library (like the real chat)', hint: 'Retrieval can pick passages from any document, as it does for your users.'},
  {value: 'document', label: 'This document only', hint: 'Isolates this document, to separate retrieval problems from clutter in the library.'},
];

interface RunDialogProps {
  documents: QuestionList['documents'];
  defaultDocumentId: string;
  answerModel: string | undefined;
  judgeModel: string | undefined;
  onRun: (documentId: string, scope: EvalRun['scope']) => Promise<void>;
  onClose: () => void;
}

function RunBody({documents, defaultDocumentId, answerModel, judgeModel, onRun, onClose}: RunDialogProps) {
  const ready = documents.filter((d) => d.approved > 0);
  const [documentId, setDocumentId] = useState(ready.some((d) => d.document_id === defaultDocumentId) ? defaultDocumentId : (ready[0]?.document_id ?? ''));
  const [scope, setScope] = useState<EvalRun['scope']>('library');
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const chosen = ready.find((d) => d.document_id === documentId);

  const start = async () => {
    setStarting(true);
    setError('');
    try {
      await onRun(documentId, scope);
    } catch (caught) {
      setError(errorMessage(caught));
      setStarting(false);
    }
  };

  return (
    <DialogContent>
      <DialogTitle>Run an evaluation</DialogTitle>
      <DialogDescription>Asks the approved questions of one document the way a user would, then scores the answers.</DialogDescription>
      <div className="mt-4 space-y-4">
        {!ready.length ? (
          <Alert tone="info" title="No approved questions yet">
            Open a question and approve it first. Only approved questions are run.
          </Alert>
        ) : (
          <>
            <Field label="Document" hint={chosen ? `${pluralize(chosen.approved, 'approved question')} will be run.` : undefined}>
              {(props) => <Select {...props} value={documentId} onValueChange={setDocumentId} options={ready.map((d) => ({value: d.document_id, label: d.document_name ?? 'Deleted document', detail: `${d.approved} approved`}))} />}
            </Field>
            <Field label="Where to search" hint={SCOPES.find((option) => option.value === scope)?.hint}>
              {(props) => <Select {...props} value={scope} onValueChange={(value) => setScope(value as EvalRun['scope'])} options={SCOPES.map(({value, label}) => ({value, label}))} />}
            </Field>
            <p className="text-xs text-muted">
              Answers are written by {answerModel ?? 'the chat model'} and scored by {judgeModel ?? 'the judge model'}. This uses paid model calls, and uploads are paused until it finishes.
            </p>
          </>
        )}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose} disabled={starting}>
          Cancel
        </Button>
        <Button loading={starting} disabled={!chosen} onClick={() => void start()}>
          <Play aria-hidden />
          Run evaluation
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

/** Starts a run: which document's approved questions, and where to search. */
export function RunDialog({open, ...rest}: RunDialogProps & {open: boolean}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : rest.onClose())}>
      {open ? <RunBody {...rest} /> : null}
    </Dialog>
  );
}
