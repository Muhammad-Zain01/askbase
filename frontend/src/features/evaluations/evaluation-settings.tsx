import {useState, type FormEvent} from 'react';
import {modelChoiceOptions} from '@/features/settings/chat-models';
import {SettingsRow} from '@/features/settings/settings-row';
import {useAppSettings} from '@/features/settings/use-app-settings';
import type {EvaluationModel} from '@/lib/api/evaluations';
import {errorMessage} from '@/lib/api/http';
import {getSetupOptions} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Select} from '@/ui/select';
import {Tile, TileFooter, TileHeader} from '@/ui/tile';
import {toast} from '@/ui/toast';

/** The one model that writes and checks answers. Only providers with a saved key are offered. Members read it. */
export function EvaluationSettings({saved, editable, onSave}: {saved: EvaluationModel; editable: boolean; onSave: (choice: EvaluationModel) => Promise<void>}) {
  const options = useResource('setup-options', getSetupOptions);
  const {state} = useAppSettings();
  const keys = state.status === 'loaded' ? state.settings.credentials : [];
  const providers = (options.data?.providers ?? []).filter(({id, roles}) =>
    roles.includes('evaluation') && keys.some((key) => key.provider === id && key.slot === 'primary'));
  const [choice, setChoice] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const changed = choice.provider !== saved.provider || choice.model !== saved.model;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSave(choice);
      toast.success('Configuration saved');
    } catch (caught) {
      setError(errorMessage(caught));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)}>
      <Tile>
        <TileHeader title="Model" info="Checks every answer. Use a strong model: a weak one makes mistakes. Reports checked by different models can’t be compared exactly." />
        <div className="divide-y divide-border">
          <SettingsRow label="Provider">
            {(props) => (
              <Select {...props} value={choice.provider} disabled={!editable} options={providers.map(({id, name}) => ({value: id, label: name}))}
                onValueChange={(id) => {
                  const next = providers.find((provider) => provider.id === id);
                  if (next?.chat_models[0]) setChoice({provider: next.id, model: next.chat_models[0]});
                }} />
            )}
          </SettingsRow>
          <SettingsRow label="Model">
            {(props) => (
              <Select {...props} value={choice.model} disabled={!editable} onValueChange={(model) => setChoice({...choice, model})}
                options={modelChoiceOptions(choice.model, providers.find(({id}) => id === choice.provider)?.chat_models ?? [])} />
            )}
          </SettingsRow>
        </div>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {editable ? <TileFooter><Button type="submit" loading={saving} disabled={!changed}>Save</Button></TileFooter> : null}
      </Tile>
    </form>
  );
}
