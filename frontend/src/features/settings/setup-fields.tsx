import type {AppSettings} from '@/lib/api/settings';
import {KeyTest} from './key-test';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {SettingsRow} from './settings-row';
import {needsEvaluationKey, type ProviderId, type SetupOptions} from '@/lib/api/setup';
import {DEFAULT_MODEL_VALUE, modelChoiceOptions} from './chat-models';
import {CHUNK_SIZE_MAX, CHUNK_SIZE_MIN, type SettingsFormErrors, type SettingsFormValues} from './settings-form';

/** `rows` lays the fields out as settings rows (inside a tile) instead of a stacked form. */
interface RoleFields {
  credentials: AppSettings['credentials'];
  orgId?: string;
  active?: boolean;
}

export function ProviderFields({options, values, credentials, orgId, active, allowDefault, rows, onChange, errors}: {
  options: SetupOptions;
  values: SettingsFormValues;
  allowDefault?: boolean;
  rows?: boolean;
  onChange: (patch: Partial<SettingsFormValues>) => void;
  errors?: SettingsFormErrors;
} & RoleFields) {
  const Item = rows ? SettingsRow : Field;
  const provider = options.providers.find(({id}) => id === values.provider) ?? options.providers[0];
  const primary = credentials.find((entry) => entry.provider === provider.id && entry.slot === 'primary');
  const models = modelChoiceOptions(values.chatModel, provider.chat_models);
  if (allowDefault) models.unshift({value: DEFAULT_MODEL_VALUE, label: `Default · ${provider.chat_models[0]}`});

  return (
    <div className={rows ? 'divide-y divide-border' : 'space-y-4'}>
      <Item label="Model provider">
        {(props) => <Select {...props} value={values.provider} options={options.providers.map(({id, name}) => ({value: id, label: name}))} onValueChange={(id) => {
          const next = options.providers.find((item) => item.id === id);
          if (next) onChange({provider: next.id, chatModel: allowDefault ? '' : next.chat_models[0], apiKey: ''});
        }} />}
      </Item>
      <Item label={`${provider.name} API key`} optional={Boolean(primary)} hint={primary ? `Replacing this key affects ${primary.roles.join(', ') || 'saved configurations'}.` : 'Receives chat messages and selected evidence for hosted processing.'} error={errors?.apiKey}>
        {(props) => <Input {...props} type="password" autoComplete="off" maxLength={1024} value={values.apiKey}
          onChange={(event) => onChange({apiKey: event.target.value})} />}
      </Item>
      <KeyTest orgId={orgId} active={active} rows={rows} role="chat" provider={provider.id} slot="primary" apiKey={values.apiKey} saved={Boolean(primary)} />
      <Item label="Chat model" error={errors?.chatModel}>
        {(props) => <Select {...props} value={values.chatModel || DEFAULT_MODEL_VALUE} options={models}
          onValueChange={(model) => onChange({chatModel: model === DEFAULT_MODEL_VALUE ? '' : model})} />}
      </Item>
    </div>
  );
}

export function IndexingFields({options, values, rows, onChange, errors, credentials, orgId, active}: {
  options: SetupOptions;
  values: SettingsFormValues;
  rows?: boolean;
  onChange: (patch: Partial<SettingsFormValues>) => void;
  errors?: SettingsFormErrors;
} & RoleFields) {
  const Item = rows ? SettingsRow : Field;
  const provider = values.embeddingProvider;
  const separateVendor = !orgId && needsEvaluationKey(options, values.provider);
  const shared = !separateVendor && values.embeddingSlot === 'primary';
  const embeddingProviders = options.providers.filter(({roles}) => roles.includes('embedding'));
  const canShare = (id: ProviderId) => orgId
    ? credentials.some((entry) => entry.provider === id && entry.slot === 'primary')
    : id === values.provider;
  const separate = credentials.find((entry) => entry.provider === provider && entry.slot === 'embedding');
  const chunkSize = (
    <Item label="Chunk size" info={`${CHUNK_SIZE_MIN} to ${CHUNK_SIZE_MAX} characters per passage. Smaller chunks focus on details. Larger chunks keep more context together.`} error={errors?.chunkSize}>
      {(props) => <Input {...props} type="number" min={CHUNK_SIZE_MIN} max={CHUNK_SIZE_MAX} required value={values.chunkSize}
        className={rows ? 'max-w-40' : undefined} onChange={(event) => onChange({chunkSize: event.target.value})} />}
    </Item>
  );
  const chunkOverlap = (
    <Item label="Chunk overlap" info="Characters repeated across neighboring passages. Some overlap keeps related sentences together. Too much repeats search results." error={errors?.chunkOverlap}>
      {(props) => <Input {...props} type="number" min={0} max={CHUNK_SIZE_MAX - 1} required value={values.chunkOverlap}
        className={rows ? 'max-w-40' : undefined} onChange={(event) => onChange({chunkOverlap: event.target.value})} />}
    </Item>
  );
  return (
    <div className={rows ? 'divide-y divide-border' : 'space-y-4'}>
      <Item label="Embedding provider" hint="Receives document passages and search queries. Processing is hosted.">
        {(props) => <Select {...props} value={provider} options={embeddingProviders.map(({id, name}) => ({value: id, label: name}))}
          onValueChange={(id) => {
            const next = options.providers.find((entry) => entry.id === id);
            if (next) onChange({embeddingProvider: next.id, embeddingSlot: separateVendor ? 'primary' : 'embedding', embeddingApiKey: ''});
          }} />}
      </Item>
      {!separateVendor && <Item label="Embedding credential" hint="Reusing the provider key also shares future key rotations.">
        {(props) => <Select {...props} value={values.embeddingSlot} options={[
          ...(canShare(provider) ? [{value: 'primary', label: 'Reuse provider key'}] : []),
          {value: 'embedding', label: 'Separate embedding key'},
        ]} onValueChange={(key) => onChange({embeddingSlot: key === 'primary' ? 'primary' : 'embedding', embeddingApiKey: ''})} />}
      </Item>}
      {!shared && <Item label={separateVendor ? 'Embedding and evaluation API key' : 'Embedding API key'} optional={Boolean(separate)} error={errors?.embeddingApiKey}
        hint={separateVendor ? 'This provider will also receive evaluation questions, passages and answers for generation and grading.' : separate ? `Replacing this key affects ${separate.roles.join(', ') || 'saved configurations'}.` : undefined}>
        {(props) => <Input {...props} type="password" autoComplete="off" maxLength={1024} value={values.embeddingApiKey}
          onChange={(event) => onChange({embeddingApiKey: event.target.value})} />}
      </Item>}
      <KeyTest orgId={orgId} active={active} rows={rows} role="embedding" provider={provider} slot={values.embeddingSlot}
        apiKey={shared ? values.apiKey : values.embeddingApiKey} saved={shared ? canShare(provider) : Boolean(separate)} />
      <Item label="Embedding model" info="An embedding represents the meaning of text as numbers so a search can find similar ideas even with different wording.">
        {(props) => <Select {...props} value={values.embeddingModel} options={options.embedding_models.map((model) => ({value: model, label: model}))}
          onValueChange={(embeddingModel) => onChange({embeddingModel})} />}
      </Item>
      {rows ? <>{chunkSize}{chunkOverlap}</> : <div className="grid gap-4 sm:grid-cols-2">{chunkSize}{chunkOverlap}</div>}
    </div>
  );
}
