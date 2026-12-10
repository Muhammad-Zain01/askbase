import {useState, type FormEvent} from 'react';
import {Check} from 'lucide-react';
import {errorMessage, MAX_ORGANIZATION_NAME, PASSWORD_MAX, PASSWORD_MIN} from '@/lib/api';
import {getSetupOptions, type OrganizationSetup, type SetupOptions} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardContent} from '@/ui/card';
import {Field, Input} from '@/ui/input';
import {IndexingFields, ProviderFields} from '@/features/settings/setup-fields';
import {validateSettings, type SettingsFormValues} from '@/features/settings/settings-form';

interface OwnerDetails {
  name: string;
  email: string;
  password: string;
}

interface WizardProps {
  firstRun?: boolean;
  onComplete: (setup: OrganizationSetup, owner: OwnerDetails) => Promise<void>;
  onCancel?: () => void;
}

const WORKSPACE_STEPS = ['Organization', 'Model provider', 'Indexing'] as const;

export function SetupWizard(props: WizardProps) {
  const options = useResource('setup-options', getSetupOptions);
  if (options.error) return <Alert tone="danger" action={<Button variant="outline" onClick={options.reload}>Try again</Button>}>{options.error}</Alert>;
  if (!options.data) return <p role="status" className="text-sm text-muted">Loading setup…</p>;
  return <WizardForm {...props} options={options.data} />;
}

function WizardForm({firstRun, onComplete, onCancel, options}: WizardProps & {options: SetupOptions}) {
  const steps = firstRun ? ['Owner account', ...WORKSPACE_STEPS] as const : WORKSPACE_STEPS;
  const [index, setIndex] = useState(0);
  const step = steps[index];
  const [owner, setOwner] = useState<OwnerDetails>({name: '', email: '', password: ''});
  const [name, setName] = useState('');
  const [values, setValues] = useState<SettingsFormValues>({
    provider: options.providers[0].id, chatModel: options.providers[0].chat_models[0], apiKey: '',
    embeddingModel: options.embedding_models[0], chunkSize: String(options.chunk_size), chunkOverlap: String(options.chunk_overlap),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const validEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner.email.trim());
  const errors = validateSettings(values);
  if (!values.apiKey.trim()) errors.apiKey = 'Enter an API key for the selected provider.';
  const update = (patch: Partial<SettingsFormValues>) => {
    setValues((previous) => ({...previous, ...patch}));
    setError('');
  };
  const goTo = (index: number) => {
    setIndex(index);
    setSubmitted(false);
    setError('');
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setSubmitted(true);
    if (step === 'Owner account' && (!owner.name.trim() || !validEmail || owner.password.length < PASSWORD_MIN)) return;
    if (step === 'Organization' && !name.trim()) return;
    if (step === 'Model provider' && (errors.apiKey || errors.chatModel)) return;
    if (step !== 'Indexing') {
      goTo(index + 1);
      return;
    }
    if (Object.keys(errors).length) return;
    setBusy(true);
    setError('');
    try {
      await onComplete({name: name.trim(), settings: {
        provider: values.provider, chat_model: values.chatModel, api_key: values.apiKey.trim(),
        embedding_model: values.embeddingModel, chunk_size: Number(values.chunkSize), chunk_overlap: Number(values.chunkOverlap),
      }}, {...owner, name: owner.name.trim(), email: owner.email.trim()});
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  const content = (
    <div className={cn('space-y-6', firstRun && '[--control-h:44px]')}>
      <h1 className={cn('font-semibold tracking-tight', firstRun ? 'text-3xl' : 'text-lg')}>
        {firstRun ? 'Set up AskBase' : 'Create an organization'}
      </h1>
      <ol aria-label="Setup steps" className="flex gap-2 text-xs sm:gap-3">
        {steps.map((label, i) => (
          <li key={label} aria-current={i === index ? 'step' : undefined} className={cn(
            'flex min-w-0 flex-1 items-start gap-1 border-t-2 pt-2 leading-snug',
            i === index ? 'border-primary font-semibold text-primary' :
              i < index ? 'border-primary/40 text-fg' : 'border-border text-muted',
          )}>
            {i < index ? <Check className="mt-0.5 size-3 shrink-0" aria-hidden /> : null}{label}
          </li>
        ))}
      </ol>
      <form key={step} onSubmit={(event) => void submit(event)} className="space-y-4">
        <h2 className="text-base font-semibold">{step}</h2>
        {step === 'Owner account' ? <>
          <Field label="Your name" error={submitted && !owner.name.trim() ? 'Enter your name.' : undefined}>
            {(props) => <Input {...props} autoFocus required autoComplete="name" maxLength={80} value={owner.name} onChange={(event) => setOwner({...owner, name: event.target.value})} />}
          </Field>
          <Field label="Email" error={submitted && !validEmail ? 'Enter a valid email address.' : undefined}>
            {(props) => <Input {...props} type="email" required autoComplete="email" maxLength={254} value={owner.email} onChange={(event) => setOwner({...owner, email: event.target.value})} />}
          </Field>
          <Field label="Password" hint={`At least ${PASSWORD_MIN} characters.`}>
            <Input type="password" required autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} value={owner.password} onChange={(event) => setOwner({...owner, password: event.target.value})} />
          </Field>
        </> : null}
        {step === 'Organization' ? <Field label="Organization name" error={submitted && !name.trim() ? 'Enter an organization name.' : undefined}>
          {(props) => <Input {...props} autoFocus required maxLength={MAX_ORGANIZATION_NAME} value={name} onChange={(event) => setName(event.target.value)} />}
        </Field> : null}
        {step === 'Model provider' ? <ProviderFields options={options} values={values} configured={[]} errors={submitted ? errors : undefined} onChange={update} /> : null}
        {step === 'Indexing' ? <IndexingFields embeddingModels={options.embedding_models} values={values} errors={submitted ? errors : undefined} onChange={update} /> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          {index > 0 || onCancel ? <Button variant="outline" onClick={index > 0 ? () => goTo(index - 1) : onCancel} disabled={busy}>{index > 0 ? 'Back' : 'Cancel'}</Button> : null}
          <Button type="submit" loading={busy}>{step === 'Indexing' ? (firstRun ? 'Set up AskBase' : 'Create organization') : 'Continue'}</Button>
        </div>
      </form>
    </div>
  );

  return firstRun ? content : <Card className="w-full max-w-xl"><CardContent>{content}</CardContent></Card>;
}
