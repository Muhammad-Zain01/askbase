import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {SettingsRow} from './settings-row';
import {SearchModeSchema, type ProviderId, type SearchMode, type SetupOptions} from '@/lib/api/setup';
import {DEFAULT_MODEL_VALUE, modelChoiceOptions} from './chat-models';
import {CHUNK_SIZE_MAX, CHUNK_SIZE_MIN, SEARCH_MODE_LABEL, type SettingsFormErrors, type SettingsFormValues} from './settings-form';

const SEARCH_MODES: SearchMode[] = ['hybrid', 'semantic'];

/** `rows` lays the fields out as settings rows (inside a card) instead of a stacked form. */
export function ProviderFields({options, values, configured, allowDefault, rows, onChange, errors}: {
  options: SetupOptions;
  values: SettingsFormValues;
  configured: ProviderId[];
  allowDefault?: boolean;
  rows?: boolean;
  onChange: (patch: Partial<SettingsFormValues>) => void;
  errors?: SettingsFormErrors;
}) {
  const Item = rows ? SettingsRow : Field;
  const provider = options.providers.find(({id}) => id === values.provider) ?? options.providers[0];
  const hasKey = configured.includes(provider.id);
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
      <Item label={`${provider.name} API key`} optional={hasKey} hint={hasKey ? 'A key is saved. Enter a new one to replace it.' : 'Used for chat and document indexing.'} error={errors?.apiKey}>
        {(props) => <Input {...props} type="password" autoComplete="off" maxLength={1024} value={values.apiKey}
          onChange={(event) => onChange({apiKey: event.target.value})} />}
      </Item>
      <Item label="Chat model" error={errors?.chatModel}>
        {(props) => <Select {...props} value={values.chatModel || DEFAULT_MODEL_VALUE} options={models}
          onValueChange={(model) => onChange({chatModel: model === DEFAULT_MODEL_VALUE ? '' : model})} />}
      </Item>
    </div>
  );
}

export function IndexingFields({embeddingModels, values, rows, onChange, errors}: {
  embeddingModels: string[];
  values: SettingsFormValues;
  rows?: boolean;
  onChange: (patch: Partial<SettingsFormValues>) => void;
  errors?: SettingsFormErrors;
}) {
  const Item = rows ? SettingsRow : Field;
  const chunkSize = (
    <Item label="Chunk size" hint={`${CHUNK_SIZE_MIN} to ${CHUNK_SIZE_MAX} characters per passage`} error={errors?.chunkSize}>
      {(props) => <Input {...props} type="number" min={CHUNK_SIZE_MIN} max={CHUNK_SIZE_MAX} required value={values.chunkSize}
        className={rows ? 'max-w-40' : undefined} onChange={(event) => onChange({chunkSize: event.target.value})} />}
    </Item>
  );
  const chunkOverlap = (
    <Item label="Chunk overlap" hint="Shared characters between passages" error={errors?.chunkOverlap}>
      {(props) => <Input {...props} type="number" min={0} max={CHUNK_SIZE_MAX - 1} required value={values.chunkOverlap}
        className={rows ? 'max-w-40' : undefined} onChange={(event) => onChange({chunkOverlap: event.target.value})} />}
    </Item>
  );
  return (
    <div className={rows ? 'divide-y divide-border' : 'space-y-4'}>
      <Item label="Embedding model" hint="Turns passages into vectors for search.">
        {(props) => <Select {...props} value={values.embeddingModel} options={embeddingModels.map((model) => ({value: model, label: model}))}
          onValueChange={(embeddingModel) => onChange({embeddingModel})} />}
      </Item>
      <Item label="Search" hint="Keywords help find exact names, codes and numbers.">
        {(props) => <Select {...props} value={values.searchMode} options={SEARCH_MODES.map((mode) => ({value: mode, label: SEARCH_MODE_LABEL[mode]}))}
          onValueChange={(value) => onChange({searchMode: SearchModeSchema.parse(value)})} />}
      </Item>
      {rows ? <>{chunkSize}{chunkOverlap}</> : <div className="grid gap-4 sm:grid-cols-2">{chunkSize}{chunkOverlap}</div>}
    </div>
  );
}
