import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import type {ProviderId, SetupOptions} from '@/lib/api/setup';
import {DEFAULT_MODEL_VALUE, modelChoiceOptions} from './chat-models';
import {CHUNK_SIZE_MAX, CHUNK_SIZE_MIN, type SettingsFormErrors, type SettingsFormValues} from './settings-form';

export function ProviderFields({options, values, configured, allowDefault, onChange, errors}: {
  options: SetupOptions;
  values: SettingsFormValues;
  configured: ProviderId[];
  allowDefault?: boolean;
  onChange: (patch: Partial<SettingsFormValues>) => void;
  errors?: SettingsFormErrors;
}) {
  const provider = options.providers.find(({id}) => id === values.provider) ?? options.providers[0];
  const hasKey = configured.includes(provider.id);
  const models = modelChoiceOptions(values.chatModel, provider.chat_models);
  if (allowDefault) models.unshift({value: DEFAULT_MODEL_VALUE, label: `Default · ${provider.chat_models[0]}`});

  return (
    <div className="space-y-4">
      <Field label="Model provider">
        {(props) => <Select {...props} value={values.provider} options={options.providers.map(({id, name}) => ({value: id, label: name}))} onValueChange={(id) => {
          const next = options.providers.find((item) => item.id === id);
          if (next) onChange({provider: next.id, chatModel: allowDefault ? '' : next.chat_models[0], apiKey: ''});
        }} />}
      </Field>
      <Field label={`${provider.name} API key`} optional={hasKey} hint={hasKey ? 'A key is saved. Enter a new one to replace it.' : 'Used for chat and document indexing.'} error={errors?.apiKey}>
        {(props) => <Input {...props} type="password" autoComplete="off" maxLength={1024} value={values.apiKey}
          onChange={(event) => onChange({apiKey: event.target.value})} />}
      </Field>
      <Field label="Chat model" error={errors?.chatModel}>
        {(props) => <Select {...props} value={values.chatModel || DEFAULT_MODEL_VALUE} options={models}
          onValueChange={(model) => onChange({chatModel: model === DEFAULT_MODEL_VALUE ? '' : model})} />}
      </Field>
    </div>
  );
}

export function IndexingFields({embeddingModels, values, onChange, errors}: {
  embeddingModels: string[];
  values: SettingsFormValues;
  onChange: (patch: Partial<SettingsFormValues>) => void;
  errors?: SettingsFormErrors;
}) {
  return (
    <div className="space-y-4">
      <Field label="Embedding model" hint="Turns passages into vectors for search.">
        {(props) => <Select {...props} value={values.embeddingModel} options={embeddingModels.map((model) => ({value: model, label: model}))}
          onValueChange={(embeddingModel) => onChange({embeddingModel})} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Chunk size" hint={`${CHUNK_SIZE_MIN} to ${CHUNK_SIZE_MAX} characters per passage`} error={errors?.chunkSize}>
          {(props) => <Input {...props} type="number" min={CHUNK_SIZE_MIN} max={CHUNK_SIZE_MAX} required value={values.chunkSize}
            onChange={(event) => onChange({chunkSize: event.target.value})} />}
        </Field>
        <Field label="Chunk overlap" hint="Shared characters between passages" error={errors?.chunkOverlap}>
          {(props) => <Input {...props} type="number" min={0} max={CHUNK_SIZE_MAX - 1} required value={values.chunkOverlap}
            onChange={(event) => onChange({chunkOverlap: event.target.value})} />}
        </Field>
      </div>
    </div>
  );
}
