import {useState, type FormEvent} from 'react';
import {Link} from 'react-router';
import {withoutMarkers} from '@/features/chat/conversation';
import {ExpectedFields, QuestionField, type QuestionValues} from '@/features/evaluations/question-fields';
import {questionBody} from '@/features/evaluations/question-values';
import {Section} from '@/features/evaluations/section';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, promoteExchange, type Exchange} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Field} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {toast} from '@/ui/toast';

type Rating = 'good' | 'bad';
const RATINGS: {value: Rating; label: string}[] = [{value: 'good', label: 'Good'}, {value: 'bad', label: 'Bad'}];

/** Turns a visitor question into an evaluation question. A person rates the answer here and approves the question in Questions. */
export function PromoteForm({exchange, onDone}: {exchange: Exchange; onDone: () => void}) {
  const orgId = useOrgId();
  const [values, setValues] = useState<QuestionValues>({question: exchange.question, expects: 'answer', good_answer: '', sources: []});
  const [rating, setRating] = useState<Rating | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (exchange.evaluationQuestionId) {
    return (
      <Alert tone="success" title="Added to your evaluation questions"
        action={<Link to={`/evaluations/questions?question=${exchange.evaluationQuestionId}`} className={buttonVariants({variant: 'outline', size: 'sm'})}>Review</Link>} />
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await promoteExchange(orgId, exchange.id, rating === 'good'
        ? {question: values.question.trim(), was_good: true}
        : {...questionBody(values), was_good: false});
      toast.success('Added to the evaluation questions');
      onDone();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-5">
      <QuestionField values={values} onChange={setValues} />
      {exchange.followUp ? <Alert tone="info">This was a follow-up. Word the question so it makes sense by itself.</Alert> : null}
      <Section title="Answer"><p className="whitespace-pre-wrap text-sm">{withoutMarkers(exchange.answer)}</p></Section>
      {exchange.usedOtherTools ? <Alert tone="info">This answer used other tools. The test uses your documents only.</Alert> : null}
      <Field label="Was this a good answer?">
        {() => <Segmented aria-label="Was this a good answer?" value={rating} onValueChange={setRating} options={RATINGS} />}
      </Field>
      {rating === 'bad' ? <ExpectedFields values={values} onChange={setValues} /> : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="flex justify-end"><Button type="submit" loading={busy} disabled={!rating || !values.question.trim()}>Add question</Button></div>
    </form>
  );
}
