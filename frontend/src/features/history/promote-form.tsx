import {useState, type FormEvent} from 'react';
import {Link} from 'react-router';
import {useDocuments} from '@/features/documents/documents-context';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, promoteExchange, type Exchange} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Textarea} from '@/ui/textarea';
import {toast} from '@/ui/toast';

const KINDS = [
  {value: 'answer', label: 'The documents answer it'},
  {value: 'unanswerable', label: 'The documents do not answer it'},
];

/**
 * Turns a visitor question into a draft evaluation question. The reference answer is written by the person: what the
 * assistant said is not treated as correct. The new question waits for review on the Questions page.
 */
export function PromoteForm({exchange, onDone}: {exchange: Exchange; onDone: () => void}) {
  const orgId = useOrgId();
  const {documents} = useDocuments();
  const ready = (documents ?? []).filter((document) => document.status === 'ready');
  const cited = exchange.sources.find((source) => ready.some((document) => document.id === source.document_id))?.document_id;
  const [documentId, setDocumentId] = useState('');
  const [question, setQuestion] = useState(exchange.question);
  const [kind, setKind] = useState<'answer' | 'unanswerable' | ''>('');
  const [referenceAnswer, setReferenceAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = ready.find(document => document.id === documentId);
  const suggested = ready.find(document => document.id === cited);
  const valid = !!selected && !!kind && !!question.trim() && !!referenceAnswer.trim();

  if (exchange.promotedCaseId) {
    return (
      <Alert tone="success" title="Added to your evaluation questions">
        <span>
          Review and approve it on the{' '}
          <Link to="/evaluations/questions" className="text-link font-medium">
            Questions page
          </Link>
          .
        </span>
      </Alert>
    );
  }

  if (ready.length === 0) return <Alert tone="info">Add and index a document before turning questions into tests.</Alert>;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || !kind || busy) return;
    setBusy(true);
    setError(null);
    try {
      await promoteExchange(orgId, exchange.id, {documentId, question: question.trim(), referenceAnswer: referenceAnswer.trim(), kind});
      toast.success('Added to the evaluation questions');
      onDone();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field label="Question">{(props) => <Input {...props} required maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} />}</Field>
      <Field label="Document" hint={suggested ? `The reply cited ${suggested.filename}. Check that it is the right source for this question.` : 'Choose the document you want to test, even if it does not contain the answer.'}>
        {(props) => <Select {...props} placeholder="Choose a document" value={selected?.id ?? ''} onValueChange={value => { setDocumentId(value); setKind(''); }} options={ready.map((document) => ({value: document.id, label: document.filename}))} />}
      </Field>
      <Field label="Expected result" info="If the document lacks the answer, choose “The documents do not answer it” to test whether the assistant avoids guessing.">
        {(props) => <Select {...props} disabled={!selected} placeholder="Choose what should happen" value={kind}
          onValueChange={value => { if (value === 'answer' || value === 'unanswerable') setKind(value); }} options={KINDS} />}
      </Field>
      <Field label="Reference answer" info={kind === 'unanswerable' ? 'Describe how the assistant should explain that the information is missing.' : 'What a correct answer says, in your own words.'}>
        {(props) => <Textarea {...props} required rows={3} maxLength={8000} value={referenceAnswer} onChange={(event) => setReferenceAnswer(event.target.value)} />}
      </Field>
      <div className="flex justify-end">
        <Button type="submit" loading={busy} disabled={!valid}>
          Add to evaluation questions
        </Button>
      </div>
    </form>
  );
}
