import {useState} from 'react';
import {useChannels} from '@/features/channels/use-channels';
import {getAssistant} from '@/lib/api/assistant';
import {useOrgId} from '@/features/organizations/organization-context';
import {modelChoiceOptions} from '@/features/settings/chat-models';
import {useProviderModels} from '@/features/settings/use-provider-models';
import {getTools, type ToolCatalog} from '@/lib/api/tools';
import {useResource, type Resource} from '@/lib/use-resource';
import {
  deleteVersion, errorMessage, setChannelVersion, MAX_INSTRUCTIONS, MAX_VERSION_NAME, MAX_VERSION_NOTE, publishVersion, saveVersionAs, TOP_K_MAX, TOP_K_MIN,
  type Assistant, type Channel, type Version,
} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Textarea} from '@/ui/textarea';
import {toast} from '@/ui/toast';
import {PublishSummary} from './publish-summary';
import {versionLabel} from './target';
import {answerChanges, formFromVersion, validateVersion, type VersionFormValues} from './version-form';
import {AddTool} from './add-tool-drawer';
import {ChosenTools} from './version-tool-choices';
import {selectionToSave, toolChoice, toolOptions, type ToolOptions, type ToolSelection} from './version-tools';

export type VersionAction = {kind: 'publish'} | {kind: 'save'; version: Version; /** Tools already picked on the version's page. */ tools?: ToolSelection} | {kind: 'delete'; version: Version};

/**
 * Publish the draft, save a version again as a new one, or delete a version. Publish and Save as new version share
 * one form: a required name and an optional note. Saving also offers the answer settings; the embedding model and
 * chunking are shown read-only because they belong to the saved knowledge, which a new version shares. Channels pinned to
 * the source can move to the new version in the same step.
 */
export function VersionDialog({action, onClose, onSuccess, tools, channels, assistant}: {
  channels?: Channel[];
  assistant?: Assistant;
  tools?: Resource<ToolCatalog>;
  action: VersionAction;
  onClose: () => void;
  onSuccess: (created: Version | null) => void;
}) {
  const orgId = useOrgId();
  const source = action.kind === 'save' ? action.version : undefined;
  const [start] = useState(() => action.kind === 'save' ? selectionToSave(action.version, action.tools) : null);
  const [values, setValues] = useState<VersionFormValues>(() => ({...formFromVersion(source), ...(start && {tools: start.tools})}));
  const [move, setMove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const deleting = action.kind === 'delete';
  const channelList = useChannels(!deleting && !channels);
  const settings = useResource(action.kind === 'publish' && !assistant ? orgId : null, signal => getAssistant(orgId, signal));
  const rows = channels ?? channelList.data;
  const saved = assistant ?? settings.data;
  const loaded = useResource(deleting || tools ? null : orgId, (signal) => getTools(orgId, signal));
  const catalog = tools ?? loaded;
  const options = toolOptions(catalog.data, source);
  const pinned = source ? (rows ?? []).filter((channel) => channel.versionPin === source.number) : [];
  const unconfirmed = options.operations.filter(({key}) => start?.confirm.includes(key) && !values.tools.operations.includes(key));
  const label = {publish: 'Publish version', save: 'Save as new version', delete: 'Delete version'}[action.kind];
  const errors = validateVersion(values, action.kind === 'save');
  const previewError = channelList.error ?? settings.error ?? catalog.error;
  const ready = rows && (source || saved) && catalog.data && !previewError;
  const valid = deleting || (!!ready && Object.keys(errors).length === 0);
  const change = (patch: Partial<VersionFormValues>) => { setError(''); setValues((current) => ({...current, ...patch})); };

  async function submit() {
    if (busy || !valid) return;
    setBusy(true);
    setError('');
    try {
      if (action.kind === 'delete') {
        await deleteVersion(orgId, action.version.number);
        toast.success(`${versionLabel(action.version)} deleted`);
        onSuccess(null);
      } else {
        const labels = {name: values.name, note: values.note};
        const version = action.kind === 'save'
          ? await saveVersionAs(orgId, action.version.number, labels, answerChanges(action.version, values), toolChoice(values.tools, options))
          : await publishVersion(orgId, labels, toolChoice(values.tools, options));
        toast.success(`${versionLabel(version)} ${action.kind === 'save' ? 'saved' : 'published'}`);
        // The version exists now, so a channel that cannot move is reported and never makes this save run again.
        const stayed: string[] = [];
        for (const channel of move ? pinned : []) {
          try {
            await setChannelVersion(orgId, channel.id, version.number);
          } catch {
            stayed.push(channel.name);
          }
        }
        if (stayed.length) toast.error(`Could not move ${stayed.join(', ')}. Change the version on the channel's page.`);
        onSuccess(version);
      }
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  if (action.kind === 'delete') {
    return (
      <ConfirmSheet
        title="Delete version?"
        description={<>Permanently delete <strong>{versionLabel(action.version)}</strong>? Its passages are removed only when no other version reads them. Your draft and the versions channels serve stay unchanged.</>}
        action={label}
        busy={busy}
        error={error}
        onClose={onClose}
        onConfirm={() => void submit()}
      />
    );
  }

  return (
    <FormSheet
      noValidate
      title={label}
      description={action.kind === 'publish'
        ? 'This makes a copy of the saved draft. Channels that follow the latest version serve it immediately. Pinned channels keep their version. Unsaved edits stay private.'
        : <>Make a new version from <strong>{versionLabel(action.version)}</strong> with other answer settings. It reads the same saved knowledge, so nothing is copied. Channels that follow the latest version serve it immediately.</>}
      action={label}
      busy={busy}
      disabled={!valid}
      onClose={onClose}
      onSubmit={event => { event.preventDefault(); void submit(); }}
    >
      {previewError ? (
        <Alert tone="danger" title="Could not load the publication summary" action={
          <Button size="sm" variant="outline" onClick={() => {
            if (channelList.error) channelList.reload();
            if (settings.error) settings.reload();
            if (catalog.error) catalog.reload();
          }}>Try again</Button>
        }>{previewError}</Alert>
      ) : ready ? <PublishSummary channels={rows} moving={move ? pinned : []} assistant={saved} source={source} options={options} values={values} />
        : <p role="status" className="text-xs text-muted">Loading publication summary…</p>}
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <Field label="Version name" error={errors.name && values.name ? errors.name : undefined} info="Names are unique within your organization.">
          {(props) => <Input {...props} autoFocus maxLength={MAX_VERSION_NAME} placeholder="e.g. December support guide" value={values.name} onChange={(event) => change({name: event.target.value})} />}
        </Field>
        <Field label="Note" optional error={errors.note} info="Say what changed, for the people who choose a version.">
          {(props) => <Textarea {...props} rows={2} maxLength={MAX_VERSION_NOTE} value={values.note} onChange={(event) => change({note: event.target.value})} />}
        </Field>
        {source ? <SaveFields source={source} values={values} errors={errors} change={change} /> : null}
        <ToolFields options={options} loading={catalog.loading} defaultLimit={catalog.data?.web_call_limit} tools={values.tools} onChange={(tools) => change({tools})} />
        {source && unconfirmed.length > 0 && (
          <Alert tone="warning" title="Confirm tools that can change data">
            {versionLabel(source)} uses {unconfirmed.map((item) => item.group === 'Custom' ? `${item.connectorName}: ${item.method} ${item.name}` : `${item.group}: ${item.label}`).join(', ')}. Add it again above to keep it in the new version.
          </Alert>
        )}
        {source && pinned.length > 0 && (
          <label className="flex min-w-0 cursor-pointer items-start gap-2.5 text-sm">
            <Checkbox className="mt-0.5" checked={move} onCheckedChange={(next) => setMove(next === true)} />
            <span className="min-w-0">
              <span className="block font-medium">Move pinned channels to the new version</span>
              <span className="block text-xs text-muted [overflow-wrap:anywhere]">{pinned.map((channel) => channel.name).join(', ')} {pinned.length === 1 ? 'is' : 'are'} pinned to #{source.number}.</span>
            </span>
          </label>
        )}
      </fieldset>
      {error && <Alert tone="danger">{error}</Alert>}
    </FormSheet>
  );
}

function SaveFields({source, values, errors, change}: {
  source: Version;
  values: VersionFormValues;
  errors: ReturnType<typeof validateVersion>;
  change: (patch: Partial<VersionFormValues>) => void;
}) {
  const models = useProviderModels();
  const {settings} = source;
  return (
    <>
      <Field label="Instructions" optional error={errors.instructions} info="Appended to every answer of this version.">
        {(props) => <Textarea {...props} rows={3} maxLength={MAX_INSTRUCTIONS} value={values.instructions} onChange={(event) => change({instructions: event.target.value})} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <Field label="Answer model" error={errors.chatModel}>
          {(props) => <Select {...props} value={values.chatModel} onValueChange={(chatModel) => change({chatModel})} options={modelChoiceOptions(values.chatModel, models)} />}
        </Field>
        <Field label="Passages" error={errors.topK}>
          {(props) => <Input {...props} type="number" inputMode="numeric" min={TOP_K_MIN} max={TOP_K_MAX} value={values.topK} onChange={(event) => change({topK: event.target.value})} />}
        </Field>
      </div>
      <div className="rounded-xl bg-background p-4">
        <p className="mb-2 text-xs text-muted">More passages can recover missed details but may slow replies and cost more. To change how documents are split into passages, publish the draft.</p>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem_6rem]">
          <Field label="Embedding model">{(props) => <Input {...props} readOnly className="font-mono text-xs" value={settings.embeddingModel} />}</Field>
          <Field label="Chunk size">{(props) => <Input {...props} readOnly value={settings.chunkSize} />}</Field>
          <Field label="Overlap">{(props) => <Input {...props} readOnly value={settings.chunkOverlap} />}</Field>
        </div>
      </div>
    </>
  );
}

/**
 * What this version's published answers may use. The choice is frozen with the version, so changing Tools later never
 * changes it. Evaluations read the knowledge only, whatever is chosen here.
 */
function ToolFields({options, loading, defaultLimit, tools, onChange}: {
  options: ToolOptions;
  loading: boolean;
  defaultLimit: number | undefined;
  tools: ToolSelection;
  onChange: (tools: ToolSelection) => void;
}) {
  return (
    <fieldset className="min-w-0 rounded-xl bg-background p-4">
      <legend className="sr-only">Tools for published answers</legend>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p aria-hidden className="text-sm font-semibold">Tools for published answers</p>
        <AddTool options={options} tools={tools} onChange={onChange} description="The tools that are on in Tools now" />
      </div>
      <ChosenTools options={options} tools={tools} defaultLimit={defaultLimit} onChange={onChange} />
      <p className="mt-2.5 text-xs text-muted" role={loading ? 'status' : undefined}>
        {loading ? 'Loading your tools…' : 'The version saves instructions for the selected tools. Unchanged tools keep their source version’s instructions when you save a copy. Web and API services may charge for calls.'}
      </p>
    </fieldset>
  );
}
