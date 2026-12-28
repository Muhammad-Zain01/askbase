import {useState} from 'react';
import {Sparkles} from 'lucide-react';
import {useOrgId} from '@/features/organizations/organization-context';
import {draftAnswer, type Source} from '@/lib/api/evaluations';
import {errorMessage} from '@/lib/api/http';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';

/** Drafts the good answer from the documents, or says that they do not cover the question. */
export function DraftAnswer({question, onDraft, onNotCovered}: {
  question: string;
  /** Also gets the question it answers, because a person can edit it in the meantime. */
  onDraft: (question: string, answer: string, sources: Source[]) => void;
  onNotCovered: () => void;
}) {
  const orgId = useOrgId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** The question the documents do not answer. Editing it makes the message go away. */
  const [notCovered, setNotCovered] = useState('');

  const draft = async () => {
    setBusy(true);
    setError('');
    setNotCovered('');
    try {
      const drafted = await draftAnswer(orgId, question);
      if (drafted.good_answer) onDraft(question, drafted.good_answer, drafted.sources);
      else setNotCovered(question);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (question && notCovered === question) {
    return (
      <Alert tone="info" action={<Button size="xs" variant="outline" onClick={onNotCovered}>It should say so</Button>}>
        Your documents do not answer this.
      </Alert>
    );
  }
  return (
    <div className="space-y-3">
      <Button variant="outline" size="sm" loading={busy} disabled={!question} onClick={() => void draft()}>
        {busy ? null : <Sparkles aria-hidden />}Draft from documents
      </Button>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}
