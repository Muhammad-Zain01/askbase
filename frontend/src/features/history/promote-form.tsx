import {useState, type FormEvent} from 'react';
import {Link} from 'react-router';
import {CheckCircle2} from 'lucide-react';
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
  const [documentId, setDocumentId] = useState(cited ?? ready[0]?.id ?? '');
  const [question, setQuestion] = useState(exchange.question);
  const [kind, setKind] = useState<'answer' | 'unanswerable'>(exchange.unanswered ? 'unanswerable' : 'answer');
  const [referenceAnswer, setReferenceAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (exchange.promotedCaseId) {
    return (
      <Alert tone="success" title="Added to your evaluation questions">
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 className="size-3.5" aria-hidden />
          Review and approve it on the{' '}
          <Link to="/evaluations/questions" className="font-medium underline underline-offset-4">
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
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <p className="text-sm text-muted">Turn this into a test question. It is added as a draft for you to review.</p>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field label="Question">{(props) => <Input {...props} required maxLength={1000} value={question} onChange={(event) => setQuestion(event.target.value)} />}</Field>
      <Field label="Document" hint="The document this question is tested against.">
        {(props) => <Select {...props} value={documentId} onValueChange={setDocumentId} options={ready.map((document) => ({value: document.id, label: document.filename}))} />}
      </Field>
      <Field label="Expected result">{(props) => <Select {...props} value={kind} onValueChange={(value) => setKind(value === 'unanswerable' ? 'unanswerable' : 'answer')} options={KINDS} />}</Field>
      <Field label="Reference answer" hint={kind === 'unanswerable' ? 'For example: The documents do not say.' : 'What a correct answer says, in your own words.'}>
        {(props) => <Textarea {...props} required rows={4} maxLength={8000} value={referenceAnswer} onChange={(event) => setReferenceAnswer(event.target.value)} />}
      </Field>
      <Button type="submit" loading={busy} disabled={!question.trim() || !referenceAnswer.trim() || !documentId}>
        Add to evaluation questions
      </Button>
    </form>
  );
}
