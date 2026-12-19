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
import {Sheet, SheetContent} from '@/ui/sheet';
import {DescriptionList} from '@/ui/description-list';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {GenerationCost} from './generation-cost';
import {IndexStatus} from './index-status';
import {useIndexInfo} from './use-evaluation-data';
import {draftProblems, suggestedQuestions, MAX_QUESTIONS, nextStep, parseCount, previousStep, stepProblems, WIZARD_STEPS, type GenerationDraft, type WizardStep} from './wizard';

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
          <span className={cn(index === at ? 'font-semibold text-primary' : 'sr-only text-muted sm:not-sr-only')}>{step.label}</span>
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
  const [selection, setSelection] = useState({
    documentId: documents.some((d) => d.id === defaultDocumentId) ? defaultDocumentId : (documents[0]?.id ?? ''),
    model: '',
  });
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [shownProblems, setShownProblems] = useState(false);
  const [manualCount, setManualCount] = useState<string>();
  const index = useIndexInfo(selection.documentId);
  const document = documents.find(d => d.id === selection.documentId);
  const passages = index.data?.chunks ?? document?.chunkCount ?? 0;
  const suggested = suggestedQuestions(passages, defaults?.question_count ?? 5);
  const draft: GenerationDraft = {
    ...selection, count: manualCount ?? String(suggested), model: selection.model || defaults?.generator_model || '',
  };
  const problems = stepProblems(step, draft);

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
      <SheetContent title="Generate questions" closeDisabled>
        <div role="status" className="flex items-center gap-2 py-5 text-sm text-muted">
          <LoaderCircle className="size-4 text-muted motion-safe:animate-spin" aria-hidden />
          Starting generation…
        </div>
      </SheetContent>
    );
  }

  return (
    <SheetContent
      title="Generate questions"
      description="A model reads a document and writes test questions with expected answers and supporting quotes. You review them before they count."
      footer={
        <>
          {step === 'document' ? (
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
          ) : (
            <Button variant="outline" onClick={() => go(previousStep(step))}>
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
        </>
      }
    >
      <div className="space-y-4">
        <Steps current={step} />

        {step === 'document' ? (
          <div className="space-y-4">
            <Field label="Document" info="Only ingested documents can be used.">
              {(props) => <Select {...props} value={draft.documentId} onValueChange={documentId => { setSelection({...selection, documentId}); setManualCount(undefined); }} placeholder="Choose a document" options={documents.map((d) => ({value: d.id, label: d.filename}))} />}
            </Field>
            {draft.documentId ? index.loading ? <Skeleton className="h-5 w-2/3" /> : index.data ? <IndexStatus info={index.data} saved={savedChunking} /> : null : null}
            {!documents.length ? <Alert tone="info">No document has been ingested yet. Upload one on the Knowledge page first.</Alert> : null}
          </div>
        ) : null}

        {step === 'questions' ? (
          <div className="space-y-4">
            <Field label={`Number of questions (1–${MAX_QUESTIONS})`} hint={`Suggested count · ${suggested}. Start with one per passage, up to your saved default. You can change this. Duplicate or unsupported questions are filtered out.`}>
              {(props) => <Input {...props} type="number" inputMode="numeric" min={1} max={MAX_QUESTIONS} value={draft.count} onChange={(event) => setManualCount(event.target.value)} />}
            </Field>
            <GenerationCost provider={provider} count={parseCount(draft.count)} passages={passages} />
            {provider && <Field label="Question writer provider">
              {(props) => <Select {...props} value={provider} options={providers.map(({id, name}) => ({value: id, label: name}))}
                onValueChange={(id) => {
                  const selected = providers.find((item) => item.id === id);
                  if (selected) {
                    setOverride(selected.id);
                    setSelection({...selection, model: selected.chat_models[0]});
                  }
                }} />}
            </Field>}
            <Field label="Question writer" info="The model that reads the document and writes the questions.">
              {(props) => <Select {...props} value={draft.model} onValueChange={(model) => setSelection({...selection, model})} options={modelChoiceOptions(draft.model, providers.find((item) => item.id === provider)?.chat_models ?? [])} />}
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
            <GenerationCost provider={provider} count={parseCount(draft.count)} passages={passages} />
            <Alert tone="info">
              New questions appear in the table as “To review”, and nothing is used in a run until you approve it.
            </Alert>
            {error ? (
              <Alert tone="danger" title="Could not start">
                {error}
              </Alert>
            ) : null}
          </div>
        ) : null}
      </div>

      {shownProblems && problems.length ? (
        <ul className="mt-4 list-disc space-y-0.5 pl-4 text-xs text-danger" role="alert">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
    </SheetContent>
  );
}

/** A three-step wizard: choose the document, say how many questions and which model, then review and start. */
export function GenerateWizard({open, ...rest}: WizardProps & {open: boolean}) {
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : rest.onClose())}>
      {open ? <WizardBody {...rest} /> : null}
    </Sheet>
  );
}
