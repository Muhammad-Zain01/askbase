import {useEffect, useRef, useState, type FormEvent} from 'react';
import {Check, FileText, Globe, Plus, X} from 'lucide-react';
import {ACCEPT_ATTRIBUTE, FILE_RULES_SUMMARY} from '@/features/ingestion/file-rules';
import {useJobs} from '@/features/jobs/jobs-context';
import {errorMessage} from '@/lib/api';
import {discoverWebsite, type WebsiteInput} from '@/lib/api/sources';
import {cn} from '@/lib/cn';
import {formatBytes, pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {FileDrop} from '@/ui/file-drop';
import {Field, Input} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Sheet, SheetContent} from '@/ui/sheet';
import {WebsitePagePicker} from './website-page-picker';

const FORM_ID = 'add-source-form';
const MAX_URLS = 10;
const STEPS = {
  sources: {label: 'Sources', description: 'Choose files, web pages, or both.'},
  pages: {label: 'Choose pages', description: 'Check the URLs you want to scrape from each website.'},
  review: {label: 'Review', description: 'Review what will be sent for indexing.'},
} as const;

type Kind = 'documents' | 'web';
type Step = keyof typeof STEPS;
type Draft = {id: string; input: WebsiteInput; finding?: boolean; discoveryError?: string};

function SourceSteps({steps, current}: {steps: Step[]; current: Step}) {
  const active = steps.indexOf(current);
  return (
    <ol className="flex items-center gap-2" aria-label="Add source steps">
      {steps.map((id, index) => (
        <li key={id} aria-current={id === current ? 'step' : undefined} className="flex flex-1 items-center gap-2 text-xs last:flex-none">
          <span aria-hidden className={cn(
            'grid size-5 shrink-0 place-items-center rounded-full text-2xs font-semibold',
            index < active ? 'bg-success/12 text-success' : id === current ? 'bg-primary text-primary-text' : 'bg-surface-alt text-muted',
          )}>
            {index < active ? <Check className="size-3" /> : index + 1}
          </span>
          <span className={cn('font-medium', id === current ? 'text-fg' : 'text-muted')}>{STEPS[id].label}</span>
          {index < steps.length - 1 ? <span className="h-px flex-1 bg-border" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

function ReviewSources({files, drafts}: {files: File[]; drafts: Draft[]}) {
  return (
    <ul aria-label="Sources to index" className="divide-y divide-border overflow-hidden rounded-lg border border-border">
      {files.map((file, index) => (
        <li key={`file-${index}`} className="flex items-start gap-2.5 px-3 py-2.5 text-sm">
          <FileText className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
          <div className="min-w-0">
            <p className="break-all font-medium">{file.name}</p>
            <p className="text-xs text-muted">{formatBytes(file.size)}</p>
          </div>
        </li>
      ))}
      {drafts.map(({id, input}) => {
        const pages = input.selected_urls ?? [];
        return (
          <li key={id} className="flex items-start gap-2.5 px-3 py-2.5 text-sm">
            <Globe className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
            <div className="min-w-0">
              <p className="break-all font-medium">{input.url.trim()}</p>
              <p className="text-xs text-muted">{input.mode === 'selected' ? `${pluralize(pages.length, 'page')} selected` : 'Single page'}</p>
              {pages.length ? (
                <ul aria-label="Selected URLs" className="mt-2 space-y-0.5 break-all border-l border-border pl-2.5 text-xs text-muted">
                  {pages.map((url) => <li key={url}>{url}</li>)}
                </ul>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function validWebsiteUrl(value: string) {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function AddSourceForm({
  onClose,
  onAdd,
  onBusy,
}: {
  onClose: () => void;
  onAdd: (files: File[], websites: WebsiteInput[]) => Promise<void>;
  onBusy: (value: boolean) => void;
}) {
  const [step, setStep] = useState<Step>('sources');
  const [kind, setKind] = useState<Kind>('documents');
  const [files, setFiles] = useState<File[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const {reload: reloadJobs} = useJobs();
  const heading = useRef<HTMLHeadingElement>(null);
  const urls = drafts.filter(({input}) => input.url.trim());
  const sitesToDiscover = urls.filter(({input}) => input.mode === 'selected');
  const hasDiscovery = sitesToDiscover.length > 0;
  const steps: Step[] = hasDiscovery ? ['sources', 'pages', 'review'] : ['sources', 'review'];
  const incomplete = sitesToDiscover.some(({input, finding}) => finding || !input.discovery_id || !input.selected_urls?.length);
  const selectedOnly = !files.length && hasDiscovery && sitesToDiscover.length === urls.length;
  const primaryLabel = {
    sources: sitesToDiscover.some(({input}) => !input.discovery_id) ? 'Find pages' : 'Continue',
    pages: 'Review sources',
    review: selectedOnly ? 'Scrape selected pages' : 'Add sources',
  }[step];

  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  const addURL = () => setDrafts((current) => [...current, {id: crypto.randomUUID(), input: {url: '', mode: 'single', page_limit: 25}}]);
  const updateDraft = (id: string, update: (draft: Draft) => Draft) =>
    setDrafts((current) => current.map((draft) => draft.id === id ? update(draft) : draft));
  const changeDraft = (id: string, patch: Partial<WebsiteInput>) =>
    updateDraft(id, (draft) => ({
      id, input: {...draft.input, ...patch, discovery_id: undefined, selected_urls: undefined},
    }));
  const selectPages = (draft: Draft, selectedUrls: string[]) =>
    updateDraft(draft.id, (current) => current.input.discovery_id === draft.input.discovery_id
      ? {...current, input: {...current.input, selected_urls: selectedUrls}} : current);
  const changeKind = (next: Kind) => {
    if (next === 'web' && !drafts.length) addURL();
    setKind(next);
  };

  const go = (target: Step) => {
    setError('');
    setStep(target);
  };

  const findPages = async ({id, input}: Draft) => {
    updateDraft(id, (current) => ({...current, finding: true, discoveryError: undefined}));
    try {
      const {discovery_id} = await discoverWebsite(input.url.trim(), input.page_limit);
      updateDraft(id, (current) => current.input === input
        ? {...current, finding: false, input: {...input, discovery_id, selected_urls: []}} : current);
      reloadJobs();
    } catch (caught) {
      updateDraft(id, (current) => current.input === input
        ? {...current, finding: false, discoveryError: errorMessage(caught)} : current);
    }
  };

  const continueFromSources = () => {
    if (!files.length && !urls.length) return;
    const invalid = urls.find(({input}) => !validWebsiteUrl(input.url.trim())
      || (input.mode === 'selected' && (!Number.isInteger(input.page_limit) || input.page_limit < 1 || input.page_limit > 100)));
    if (invalid) {
      setKind('web');
      setError(!validWebsiteUrl(invalid.input.url.trim())
        ? 'Enter a valid HTTP or HTTPS URL for each website.' : 'Enter a discovery limit from 1 to 100 for each website.');
      return;
    }
    go(hasDiscovery ? 'pages' : 'review');
    for (const draft of sitesToDiscover) {
      if (!draft.input.discovery_id && !draft.finding && !draft.discoveryError) void findPages(draft);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (step === 'sources') {
      continueFromSources();
      return;
    }
    if (step === 'pages') {
      if (!incomplete) go('review');
      return;
    }
    if (incomplete) return;
    const websites = urls.map(({input}) => ({...input, url: input.url.trim(), page_limit: input.mode === 'single' ? 1 : input.page_limit}));
    setError('');
    setBusy(true);
    onBusy(true);
    try {
      await onAdd(files, websites);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
      onBusy(false);
    }
  };

  return (
    <SheetContent
      title="Add source"
      description={STEPS[step].description}
      className="w-[min(35rem,calc(100%-1rem))]"
      footer={
        <>
          <Button
            variant="outline"
            onClick={step === 'sources' ? onClose : () => go(step === 'review' && hasDiscovery ? 'pages' : 'sources')}
            disabled={busy}
          >
            {step === 'sources' ? 'Cancel' : 'Back'}
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            loading={busy}
            disabled={step === 'sources' ? !files.length && !urls.length : incomplete}
          >
            {primaryLabel}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} noValidate className="space-y-5" onSubmit={(event) => void submit(event)}>
        <SourceSteps steps={steps} current={step} />
        <h2 ref={heading} tabIndex={-1} className="sr-only">{STEPS[step].label}</h2>
        {step === 'sources' ? (
          <div className="space-y-5">
            <Segmented<Kind>
              aria-label="Source type"
              value={kind}
              onValueChange={changeKind}
              options={[
                {value: 'documents', label: `Documents${files.length ? ` (${files.length})` : ''}`},
                {value: 'web', label: `Web pages${urls.length ? ` (${urls.length})` : ''}`},
              ]}
            />
            {kind === 'documents' ? (
              <div className="space-y-3">
                <FileDrop
                  accept={ACCEPT_ATTRIBUTE}
                  hint={FILE_RULES_SUMMARY}
                  disabled={busy}
                  onFiles={(picked) => setFiles((current) => [...current, ...picked])}
                />
                {files.length ? (
                  <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Selected documents">
                    {files.map((file, index) => (
                      <li key={`${index}:${file.name}`} className="flex items-center gap-2 p-2 text-sm">
                        <FileText className="size-4 shrink-0 text-muted" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{file.name}</span>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove ${file.name}`}
                          disabled={busy}
                          onClick={() => setFiles((current) => current.filter((_, at) => at !== index))}
                        >
                          <X aria-hidden />
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                {drafts.map((draft, index) => {
                  const {id, input} = draft;
                  return (
                    <div key={id} className="space-y-3 rounded-lg border border-border p-3">
                      <div className="flex items-end gap-2">
                        <Field label={`URL ${index + 1}`} className="min-w-0 flex-1">
                          <Input
                            leading={<Globe aria-hidden />}
                            type="url"
                            placeholder="https://example.com/docs"
                            maxLength={2048}
                            value={input.url}
                            disabled={busy}
                            onChange={(event) => changeDraft(id, {url: event.target.value})}
                          />
                        </Field>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove URL ${index + 1}`}
                          disabled={busy}
                          onClick={() => setDrafts((current) => current.filter((draft) => draft.id !== id))}
                        >
                          <X aria-hidden />
                        </Button>
                      </div>
                      <Field label="Scrape scope">
                        {(props) => (
                          <Select
                            {...props}
                            value={input.mode}
                            disabled={busy}
                            onValueChange={(mode) => changeDraft(id, {mode: mode as WebsiteInput['mode']})}
                            options={[
                              {value: 'single', label: 'Single page'},
                              {value: 'selected', label: 'Choose pages from website'},
                            ]}
                          />
                        )}
                      </Field>
                      {input.mode === 'selected' ? (
                        <Field label="Discovery limit" hint="Maximum URLs to find before you choose pages.">
                          {(props) => (
                            <Input
                              {...props}
                              type="number"
                              min={1}
                              max={100}
                              value={input.page_limit || ''}
                              disabled={busy}
                              onChange={(event) => changeDraft(id, {page_limit: Number(event.target.value)})}
                            />
                          )}
                        </Field>
                      ) : null}
                    </div>
                  );
                })}
                <Button variant="outline" disabled={busy || drafts.length >= MAX_URLS} onClick={addURL}>
                  <Plus aria-hidden /> Add another URL
                </Button>
              </div>
            )}
          </div>
        ) : null}
        {step === 'pages' ? (
          <div className="space-y-3">
            {sitesToDiscover.map((draft) => (
              <section key={draft.id} className="space-y-3 rounded-lg border border-border p-3">
                <h3 className="break-all text-sm font-medium">{draft.input.url.trim()}</h3>
                <WebsitePagePicker
                  input={draft.input}
                  finding={draft.finding}
                  discoveryError={draft.discoveryError}
                  onFind={() => void findPages(draft)}
                  onSelection={(selected) => selectPages(draft, selected)}
                />
              </section>
            ))}
          </div>
        ) : null}
        {step === 'review' ? <ReviewSources files={files} drafts={urls} /> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </form>
    </SheetContent>
  );
}

export function AddSourceDrawer({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  onAdd: (files: File[], websites: WebsiteInput[]) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      {open ? <AddSourceForm onAdd={onAdd} onClose={onClose} onBusy={setBusy} /> : null}
    </Sheet>
  );
}
