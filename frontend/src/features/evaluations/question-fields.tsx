import type {Dispatch, SetStateAction} from 'react';
import type {Expects, Source} from '@/lib/api/evaluations';
import {Field} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {Textarea} from '@/ui/textarea';
import {DraftAnswer} from './draft-answer';
import {withDraft} from './question-values';
import {SourceList} from './source-list';

export interface QuestionValues {question: string; expects: Expects; good_answer: string; sources: Source[]}

const EXPECTS: {value: Expects; label: string}[] = [
  {value: 'answer', label: 'Answer it'},
  {value: 'not_covered', label: 'Say it doesn’t know'},
];

interface FieldsProps {values: QuestionValues; onChange: Dispatch<SetStateAction<QuestionValues>>}

export function QuestionField({values, onChange}: FieldsProps) {
  return (
    <Field label="Question">
      {(props) => <Textarea {...props} rows={2} maxLength={1000} value={values.question} onChange={(event) => onChange({...values, question: event.target.value})} />}
    </Field>
  );
}

/** What a correct reply is: the good answer, or that the assistant does not know. */
export function ExpectedFields({values, onChange}: FieldsProps) {
  return (
    <>
      <Field label="The assistant should">
        {() => <Segmented aria-label="The assistant should" value={values.expects} onValueChange={(expects) => onChange({...values, expects})} options={EXPECTS} />}
      </Field>
      {values.expects === 'answer' ? (
        <>
          <Field label="Good answer" info="The facts a correct reply must give. Other wording and extra detail are fine.">
            {(props) => <Textarea {...props} rows={5} maxLength={8000} value={values.good_answer} onChange={(event) => onChange({...values, good_answer: event.target.value})} />}
          </Field>
          {values.good_answer.trim() ? null : (
            <DraftAnswer question={values.question.trim()} onDraft={(...draft) => onChange((current) => withDraft(current, ...draft))}
              onNotCovered={() => onChange({...values, expects: 'not_covered'})} />
          )}
          {values.good_answer.trim() && values.sources.length ? <SourceList sources={values.sources} /> : null}
        </>
      ) : null}
    </>
  );
}
