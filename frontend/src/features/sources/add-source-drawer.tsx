import {useEffect, useRef, useState, type FormEvent} from 'react';
import {ChevronRight, FileText, Globe, Plus, X} from 'lucide-react';
import {ACCEPT_ATTRIBUTE, FILE_RULES_SUMMARY} from '@/features/ingestion/file-rules';
import {useJobs} from '@/features/jobs/jobs-context';
import {errorMessage} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {getExtractor, discoverWebsite, type WebsiteInput} from '@/lib/api/sources';
import {cn} from '@/lib/cn';
import {formatBytes, pluralize} from '@/lib/format';
import {Checkbox} from '@/ui/checkbox';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {FileDrop} from '@/ui/file-drop';
import {Field, Input} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Sheet, SheetContent} from '@/ui/sheet';
import {WebsitePagePicker} from './website-page-picker';
import {validWebsiteUrl} from './website-url';
import {useOrgId} from '@/features/organizations/organization-context';

const FORM_ID = 'add-source-form';
const MAX_URLS = 10;
const WEBSITE_URL_ERROR = 'Enter a full HTTP or HTTPS URL without credentials or a custom port.';
const STEPS = {
  sources: {label: 'Add', description: 'Upload files or import website text for the assistant to search.'},
  pages: {label: 'Pages', description: 'Choose the pages to import from each website.'},
  review: {label: 'Review', description: 'Review what will be sent for indexing.'},
} as const;

const KINDS = [
  {value: 'documents', icon: FileText, label: 'Documents'},
  {value: 'web', icon: Globe, label: 'Web pages'},
] as const;

type Kind = (typeof KINDS)[number]['value'];
type Step = keyof typeof STEPS;
type Draft = {id: string; input: WebsiteInput; urlChecked?: boolean; finding?: boolean; discoveryError?: string};

/** Where the person is in the flow, as small text steps: "1 Add / 2 Review". */
function SourceSteps({steps, current}: {steps: Step[]; current: Step}) {
  return (
    <ol className="flex items-center gap-1.5 text-xs" aria-label="Add source steps">
      {steps.map((id, index) => (
        <li key={id} aria-current={id === current ? 'step' : undefined} className={cn('flex items-center gap-1.5', id === current ? 'font-medium text-primary' : 'text-muted')}>
          {index > 0 ? <ChevronRight className="size-3 text-muted/60" aria-hidden /> : null}
          <span className="tabular-nums">{index + 1}</span>
          {STEPS[id].label}
        </li>
      ))}
    </ol>
  );
}

function ReviewSources({files, drafts}: {files: File[]; drafts: Draft[]}) {
  return (
    <ul aria-label="Sources to index" className="divide-y divide-border overflow-hidden rounded-lg border border-border">
      {files.map((file, index) => (
        <li key={`file-${index}`} className="flex items-center gap-2.5 px-3 py-2 text-sm">
          <FileText className="size-3.5 shrink-0 text-muted" aria-hidden />
          <p className="min-w-0 flex-1 truncate font-medium" title={file.name}>{file.name}</p>
          <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{formatBytes(file.size)}</span>
        </li>
      ))}
      {drafts.map(({id, input}) => {
        const pages = input.selected_urls ?? [];
        return (
          <li key={id} className="flex items-start gap-2.5 px-3 py-2 text-sm">
            <Globe className="mt-0.5 size-3.5 shrink-0 text-muted" aria-hidden />
            <div className="min-w-0">
              <p className="break-all font-mono text-xs font-medium">{input.url.trim()}</p>
              <p className="text-xs text-muted">{input.mode === 'selected' ? `${pluralize(pages.length, 'page')} selected` : input.extractor ? `Single page · ${input.extractor}` : 'Single page'}</p>
              {pages.length ? (
                <ul aria-label="Selected URLs" className="mt-1.5 space-y-0.5 break-all border-l border-border pl-2.5 font-mono text-2xs text-muted">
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
      id, urlChecked: draft.urlChecked,
      input: {...draft.input, ...patch, discovery_id: undefined, selected_urls: undefined},
    }));
  const selectPages = (draft: Draft, selectedUrls: string[]) =>
    updateDraft(draft.id, (current) => current.input.discovery_id === draft.input.discovery_id
      ? {...current, input: {...current.input, selected_urls: selectedUrls}} : current);
  const go = (target: Step) => {
    setError('');
    setStep(target);
  };

  const chooseKind = (next: Kind) => {
    if (next === 'web' && !drafts.length) addURL();
    setKind(next);
    setError('');
  };
  const back = () => {
    if (step === 'sources') onClose();
    else go(step === 'review' && hasDiscovery ? 'pages' : 'sources');
  };

  const orgId = useOrgId();
  const {data: extractor} = useResource(kind === 'web' ? orgId : null, signal => getExtractor(orgId, signal));

  const findPages = async ({id, input}: Draft) => {
    updateDraft(id, (current) => ({...current, finding: true, discoveryError: undefined}));
    try {
      const {discovery_id} = await discoverWebsite(orgId, input.url.trim(), input.page_limit);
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
    if (urls.some(({input}) => !validWebsiteUrl(input.url))) {
      setKind('web');
      setError('');
      setDrafts((current) => current.map((draft) => ({...draft, urlChecked: true})));
      return;
    }
    if (sitesToDiscover.some(({input}) => !Number.isInteger(input.page_limit) || input.page_limit < 1 || input.page_limit > 100)) {
      setKind('web');
      setError('Enter a discovery limit from 1 to 100 for each website.');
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
      className="w-[min(32rem,calc(100%-1rem))]"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={back} disabled={busy}>
            {step === 'sources' ? 'Cancel' : 'Back'}
          </Button>
          <Button
            size="sm"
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
      <form id={FORM_ID} noValidate className="space-y-4" onSubmit={(event) => void submit(event)}>
        <SourceSteps steps={steps} current={step} />
        <h2 ref={heading} tabIndex={-1} className="sr-only">{STEPS[step].label}</h2>
        {step === 'sources' ? (
          <div className="space-y-3">
            <Segmented<Kind>
              size="sm"
              aria-label="Source type"
              value={kind}
              onValueChange={chooseKind}
              options={KINDS.map(({value, icon: Icon, label}) => ({
                value,
                label: (
                  <>
                    <Icon aria-hidden /> {label}
                    {(value === 'documents' ? files.length : urls.length) ? (
                      <span className="tabular-nums text-muted">{value === 'documents' ? files.length : urls.length}</span>
                    ) : null}
                  </>
                ),
              }))}
            />
            {kind === 'documents' ? (
              <div className="space-y-3">
                <FileDrop
                  accept={ACCEPT_ATTRIBUTE}
                  hint={FILE_RULES_SUMMARY}
                  disabled={busy}
                  className="px-4 py-4"
                  onFiles={(picked) => setFiles((current) => [...current, ...picked])}
                />
                <p className="text-xs text-muted">PDFs need selectable text and can have up to 100 pages. For Word, use an unencrypted .docx file. Only the main text and tables are imported.</p>
                {files.length ? (
                  <ul className="divide-y divide-border rounded-lg border border-border" aria-label="Selected documents">
                    {files.map((file, index) => (
                      <li key={`${index}:${file.name}`} className="flex h-9 items-center gap-2 pl-3 pr-1.5 text-sm">
                        <FileText className="size-3.5 shrink-0 text-muted" aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{file.name}</span>
                        <span className="shrink-0 font-mono text-xs tabular-nums text-muted">{formatBytes(file.size)}</span>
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
                <div className="divide-y divide-border rounded-lg border border-border">
                  {drafts.map((draft, index) => {
                    const {id, input, urlChecked} = draft;
                    const urlError = urlChecked && input.url.trim() && !validWebsiteUrl(input.url) ? WEBSITE_URL_ERROR : undefined;
                    return (
                      <div key={id} className="space-y-2.5 p-3">
                        <div className="flex items-start gap-1.5">
                          <Field label={`URL ${index + 1}`} error={urlError} className="min-w-0 flex-1">
                            {(props) => (
                              <Input
                                {...props}
                                leading={<Globe aria-hidden />}
                                type="url"
                                placeholder="https://example.com/pricing"
                                maxLength={2048}
                                value={input.url}
                                disabled={busy}
                                onBlur={() => updateDraft(id, (current) => ({...current, urlChecked: true}))}
                                onChange={(event) => changeDraft(id, {url: event.target.value})}
                              />
                            )}
                          </Field>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="mt-5.5"
                            aria-label={`Remove URL ${index + 1}`}
                            disabled={busy}
                            onClick={() => setDrafts((current) => current.filter((draft) => draft.id !== id))}
                          >
                            <X aria-hidden />
                          </Button>
                        </div>
                        <div className={cn('grid gap-2.5', input.mode === 'selected' && 'sm:grid-cols-[1fr_9rem]')}>
                          <Field label="Scrape scope" info="Import only this page, or find related pages and choose which to include.">
                            {(props) => (
                              <Select
                                {...props}
                                value={input.mode}
                                disabled={busy}
                                onValueChange={(mode) => changeDraft(id, {mode: mode as WebsiteInput['mode'], extractor: undefined})}
                                options={[
                                  {value: 'single', label: 'Single page'},
                                  {value: 'selected', label: 'Choose pages from website'},
                                ]}
                              />
                            )}
                          </Field>
                          {input.mode === 'selected' ? (
                            <Field label="Discovery limit" info="Maximum URLs to find before you choose pages.">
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
                        {input.mode === 'single' && extractor ? <label className="flex items-center gap-2 text-xs">
                          <Checkbox checked={input.extractor === extractor.id} onCheckedChange={checked => changeDraft(id, {extractor: checked === true ? extractor.id : undefined})} />
                          Read with {extractor.name} · Sends this URL and may use credits
                        </label> : null}
                      </div>
                    );
                  })}
                </div>
                <Button variant="outline" size="sm" disabled={busy || drafts.length >= MAX_URLS} onClick={addURL}>
                  <Plus aria-hidden /> Add another URL
                </Button>
              </div>
            )}
          </div>
        ) : null}
        {step === 'pages' ? (
          <div className="space-y-3">
            {sitesToDiscover.map((draft) => (
              <section key={draft.id} className="space-y-2.5 rounded-lg border border-border p-3">
                <h3 className="break-all font-mono text-xs font-medium">{draft.input.url.trim()}</h3>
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
