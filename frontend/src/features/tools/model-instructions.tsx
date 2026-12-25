import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {saveInstructions, type Connector} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {FormSheet} from '@/ui/form-sheet';
import {Field} from '@/ui/input';
import {Textarea} from '@/ui/textarea';
import {toast} from '@/ui/toast';

interface Props {
  name: string;
  label: string;
  description: string;
  saved?: string;
  connector?: Pick<Connector, 'id' | 'revision'>;
  reload: () => void;
  disabled?: boolean;
}

/** Edit the model's usage guidance independently of permissions and reviewed inputs. */
export function ModelInstructions({short = false, ...props}: Props & {/** In a list of tools that is about their instructions. */ short?: boolean}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="xs" variant="outline" disabled={props.disabled} onClick={() => setOpen(true)}
        aria-label={(short ? 'Edit model instructions for ' : 'Model instructions for ') + props.label}>
        {short ? 'Edit' : 'Model instructions'}
      </Button>
      {open && <Editor {...props} close={() => setOpen(false)} />}
    </>
  );
}

function Editor({name, label, description, saved = '', connector, reload, close}: Props & {close: () => void}) {
  const org = useOrgId();
  const [value, setValue] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const python = !connector && name.startsWith('python.');
  async function save() {
    if (busy || value.trim() === saved) return;
    setBusy(true);
    setError('');
    try {
      await saveInstructions(org, name, value.trim(), connector);
      reload();
      close();
      toast.success('Model instructions saved');
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }
  return (
    <FormSheet title="Model instructions" description={label} action="Save instructions" busy={busy}
      disabled={value.trim() === saved} onClose={close} onSubmit={event => { event.preventDefault(); void save(); }}>
      <div className="space-y-1 text-sm">
        <p className="font-medium">Tool description</p>
        <p className="whitespace-pre-wrap break-words text-muted">{description}</p>
      </div>
      <Field label="When and how to use this tool" optional
        hint="The model receives this text with the tool description. Leave it blank to use the description alone. Keep secrets and private data out.">
        {props => <Textarea {...props} autoFocus disabled={busy} rows={4} maxLength={400} value={value}
          placeholder={name === 'knowledge' && !connector ? 'For policy questions, search by product and policy name.' : 'Describe the task, when to choose it and which inputs to use.'}
          onChange={event => { setValue(event.target.value); setError(''); }} />}
      </Field>
      <p className="text-xs text-muted">{python ? 'Python tools are available only in Draft chat.' :
        'Changes apply in Draft chat. Publish the Draft with this tool selected to use them in a new version. Existing versions keep their instructions.'} Saving does not enable the tool or change access.</p>
      {error && <Alert tone="danger">{error}</Alert>}
    </FormSheet>
  );
}
