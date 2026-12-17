import {getSetupOptions, type ProviderId} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {useState} from 'react';
import {Check, LoaderCircle, Sparkles} from 'lucide-react';
import {errorMessage} from '@/lib/api/http';
import type {DocumentRecord} from '@/lib/api/documents';
import type {EvalSettings} from '@/lib/api/evaluations';
import type {AppSettings} from '@/lib/api/settings';
import {modelChoiceOptions} from '@/features/settings/chat-models';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';
import {DescriptionList} from '@/ui/description-list';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {IndexStatus} from './index-status';
import {useIndexInfo} from './use-evaluation-data';
import {draftProblems, MAX_QUESTIONS, nextStep, parseCount, previousStep, stepProblems, WIZARD_STEPS, type GenerationDraft, type WizardStep} from './wizard';

interface WizardProps {
  documents: DocumentRecord[];
  defaultDocumentId: string;
  defaults: EvalSettings | undefined;
  savedChunking: AppSettings | undefined;
  onGenerate: (draft: {documentId: string; count: number; model: string; provider?: ProviderId}) => Promise<void>;
  onClose: () => void;
}

/** Numbered square steps: the current one is bold, finished ones show a check. */
function Steps({current}: {current: WizardStep}) {
  const at = WIZARD_STEPS.findIndex((step) => step.id === current);
  return (
    <ol className="flex items-center gap-2 border-b border-border pb-3" aria-label="Steps">
      {WIZARD_STEPS.map((step, index) => (
        <li key={step.id} aria-current={index === at ? 'step' : undefined} className="flex flex-1 items-center gap-2 text-xs last:flex-none">
          <span className={cn('grid size-6 shrink-0 place-items-center rounded-full text-2xs font-semibold tabular-nums', index < at ? 'bg-primary/10 text-primary' : index === at ? 'bg-primary text-primary-text' : 'border border-border text-muted')}>
            {index < at ? <Check className="size-3" aria-hidden /> : index + 1}
          </span>
          <span className={cn(index === at ? 'font-semibold text-fg' : 'text-muted')}>{step.label}</span>
          {index < WIZARD_STEPS.length - 1 ? <span className="h-px flex-1 bg-border" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

function WizardBody({documents, defaultDocumentId, defaults, savedChunking, onGenerate, onClose}: WizardProps) {
  const options = useResource('setup-options', getSetupOptions);
  const providers = options.data?.providers.filter(({id, roles}) => roles.includes('generator') && savedChunking?.credentials.some(
    (key) => key.provider === id && key.slot === 'primary')) ?? [];
  const [override, setOverride] = useState<ProviderId>();
  const provider = override ?? defaults?.generator_provider;
  const [step, setStep] = useState<WizardStep>('document');
  const [draft, setDraft] = useState<GenerationDraft>({
    documentId: documents.some((d) => d.id === defaultDocumentId) ? defaultDocumentId : (documents[0]?.id ?? ''),
    count: String(defaults?.question_count ?? 5),
    model: defaults?.generator_model ?? '',
  });
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [shownProblems, setShownProblems] = useState(false);
  const index = useIndexInfo(draft.documentId);
  const problems = stepProblems(step, draft);
  const document = documents.find((d) => d.id === draft.documentId);

  const go = (target: WizardStep) => {
    setStep(target);
    setShownProblems(false);
    setError('');
  };
  const next = () => (problems.length ? setShownProblems(true) : go(nextStep(step)));

  const start = async () => {
    if (starting || draftProblems(draft).length) return;
    setStarting(true);
    setError('');
    try {
      await onGenerate({documentId: draft.documentId, count: parseCount(draft.count)!, model: draft.model, provider});
    } catch (caught) {
      setError(errorMessage(caught));
      setStarting(false);
    }
  };

  if (starting) {
    return (
      <DialogContent className="max-w-xl" closeDisabled>
        <DialogTitle>Generate questions</DialogTitle>
        <DialogDescription className="sr-only">The generation request is being submitted.</DialogDescription>
        <div role="status" className="flex items-center gap-2 py-5 text-sm text-muted">
          <LoaderCircle className="size-4 text-muted motion-safe:animate-spin" aria-hidden />
          Starting generation…
        </div>
      </DialogContent>
    );
  }

  return (
    <DialogContent className="max-w-xl">
      <DialogTitle>Generate questions</DialogTitle>
      <DialogDescription>A model reads a document and writes test questions with expected answers and supporting quotes. You review them before they count.</DialogDescription>
      <div className="mt-4">
        <Steps current={step} />
        <div className="pt-4">

        {step === 'document' ? (
          <div className="space-y-4">
            <Field label="Document" hint="Only ingested documents can be used.">
              {(props) => <Select {...props} value={draft.documentId} onValueChange={(documentId) => setDraft({...draft, documentId})} placeholder="Choose a document" options={documents.map((d) => ({value: d.id, label: d.filename}))} />}
            </Field>
            {draft.documentId ? index.loading ? <Skeleton className="h-5 w-2/3" /> : index.data ? <IndexStatus info={index.data} saved={savedChunking} /> : null : null}
            {!documents.length ? <Alert tone="info">No document has been ingested yet. Upload one on the Knowledge page first.</Alert> : null}
          </div>
        ) : null}

        {step === 'questions' ? (
          <div className="space-y-4">
            <Field label={`Number of questions (1–${MAX_QUESTIONS})`} hint="You may get fewer questions when candidates are duplicates or their quotes do not support the question and expected answer.">
              {(props) => <Input {...props} type="number" inputMode="numeric" min={1} max={MAX_QUESTIONS} value={draft.count} onChange={(event) => setDraft({...draft, count: event.target.value})} />}
            </Field>
            {provider && <Field label="Question writer provider">
              {(props) => <Select {...props} value={provider} options={providers.map(({id, name}) => ({value: id, label: name}))}
                onValueChange={(id) => {
                  const selected = providers.find((item) => item.id === id);
                  if (selected) {
                    setOverride(selected.id);
                    setDraft({...draft, model: selected.chat_models[0]});
                  }
                }} />}
            </Field>}
            <Field label="Question writer" hint="The model that reads the document and writes the questions.">
              {(props) => <Select {...props} value={draft.model} onValueChange={(model) => setDraft({...draft, model})} options={modelChoiceOptions(draft.model, providers.find((item) => item.id === provider)?.chat_models ?? [])} />}
            </Field>
          </div>
        ) : null}

        {step === 'review' ? (
          <div className="space-y-4">
            <DescriptionList
              className="rounded-md border border-border px-3"
              items={[
                {label: 'Document', value: document?.filename ?? '—'},
                {label: 'Questions', value: draft.count},
                {label: 'Question writer', value: [provider, draft.model].filter(Boolean).join(' · ')},
              ]}
            />
            <Alert tone="info">
              This uses paid model calls. New questions appear in the table as “To review”, and nothing is used in a run until you approve it.
            </Alert>
            {error ? (
              <Alert tone="danger" title="Could not start">
                {error}
              </Alert>
            ) : null}
          </div>
        ) : null}
        </div>
      </div>

      {shownProblems && problems.length ? (
        <ul className="mt-4 list-disc space-y-0.5 pl-4 text-xs text-danger" role="alert">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}

      <DialogFooter>
        {step === 'document' ? (
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => go(previousStep(step))}>
            Back
          </Button>
        )}
        {step === 'review' ? (
          <Button onClick={() => void start()}>
            <Sparkles aria-hidden />
            Generate questions
          </Button>
        ) : (
          <Button onClick={next} disabled={!documents.length}>
            Next
          </Button>
        )}
      </DialogFooter>
    </DialogContent>
  );
}

/** A three-step wizard: choose the document, say how many questions and which model, then review and start. */
export function GenerateWizard({open, ...rest}: WizardProps & {open: boolean}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : rest.onClose())}>
      {open ? <WizardBody {...rest} /> : null}
    </Dialog>
  );
}
