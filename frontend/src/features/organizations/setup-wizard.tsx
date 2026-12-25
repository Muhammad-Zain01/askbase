import {useState, type FormEvent} from 'react';
import {ArrowLeft, ArrowRight, Check} from 'lucide-react';
import {errorMessage, MAX_ORGANIZATION_NAME, PASSWORD_MAX, PASSWORD_MIN} from '@/lib/api';
import {getSetupOptions, needsEvaluationKey, type OrganizationSetup, type SetupOptions} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {PasswordInput} from '@/ui/password-input';
import {Field, Input} from '@/ui/input';
import {Tile, TileFooter} from '@/ui/tile';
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

const DETAILS = {
  'Owner account': ['Create your owner account', 'You’ll use these details to sign in and manage your organization.'],
  Organization: ['Name your organization', 'This name appears in the sidebar for everyone on your team. You can change it later.'],
  'Model provider': ['Connect a model provider', 'Choose the service that will answer questions.'],
  Indexing: ['Set up indexing', 'Choose how to split and search your documents. The defaults work well for most collections.'],
};

export function SetupWizard(props: WizardProps) {
  const options = useResource('setup-options', getSetupOptions);
  if (options.error) return <Alert tone="danger" action={<Button variant="outline" onClick={options.reload}>Try again</Button>}>{options.error}</Alert>;
  if (!options.data) return <p role="status" className="py-8 text-center text-sm text-muted">Loading setup…</p>;
  return <WizardForm {...props} options={options.data} />;
}

function WizardForm({firstRun, onComplete, onCancel, options}: WizardProps & {options: SetupOptions}) {
  const steps = firstRun ? ['Owner account', ...WORKSPACE_STEPS] as const : WORKSPACE_STEPS;
  const [index, setIndex] = useState(0);
  const step = steps[index]!;
  const [owner, setOwner] = useState<OwnerDetails>({name: '', email: '', password: ''});
  const [name, setName] = useState('');
  const [values, setValues] = useState<SettingsFormValues>({
    provider: options.providers[0].id, chatModel: options.providers[0].chat_models[0], apiKey: '',
    embeddingProvider: options.providers[0].id, embeddingSlot: 'primary', embeddingApiKey: '',
    embeddingModel: options.embedding_models[0], chunkSize: String(options.chunk_size), chunkOverlap: String(options.chunk_overlap),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const validEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(owner.email.trim());
  const separateVendor = needsEvaluationKey(options, values.provider);
  const errors = validateSettings(values);
  if (!values.apiKey.trim()) errors.apiKey = 'Enter an API key for the selected provider.';
  if ((separateVendor || values.embeddingSlot === 'embedding') && !values.embeddingApiKey.trim()) errors.embeddingApiKey = 'Enter an embedding API key.';
  const update = (patch: Partial<SettingsFormValues>) => {
    setValues((previous) => {
      const next = {...previous, ...patch};
      if (patch.provider && needsEvaluationKey(options, patch.provider)) {
        next.embeddingSlot = 'primary';
        next.embeddingApiKey = '';
      } else if (patch.provider && previous.embeddingSlot === 'primary') {
        next.embeddingProvider = patch.provider;
        next.embeddingApiKey = '';
      }
      return next;
    });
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
        embedding_provider: values.embeddingProvider, embedding_slot: values.embeddingSlot,
        ...(separateVendor || values.embeddingSlot === 'embedding' ? {embedding_api_key: values.embeddingApiKey.trim()} : {}),
        embedding_model: values.embeddingModel, chunk_size: Number(values.chunkSize), chunk_overlap: Number(values.chunkOverlap),
      }}, {...owner, name: owner.name.trim(), email: owner.email.trim()});
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  const [title, description] = DETAILS[step];
  return (
    <div className="grid gap-2.5 md:grid-cols-[15rem_1fr] md:gap-3.5">
      <Tile className="md:self-start">
        <h1 className="text-lg font-semibold tracking-tight">{firstRun ? 'Set up AskBase' : 'Create an organization'}</h1>
        <ol aria-label="Setup steps" className="mt-3 flex gap-2.5 md:mt-5 md:flex-col md:gap-4">
          {steps.map((label, i) => (
            <li key={label} aria-current={i === index ? 'step' : undefined} className="flex items-center gap-3">
              <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums',
                i < index ? 'bg-primary/8 text-primary' : i === index ? 'bg-primary text-primary-text' : 'bg-background text-muted')}>
                {i < index ? <Check className="size-4" /> : i + 1}
              </span>
              <span className={cn('hidden text-sm md:block', i === index ? 'font-semibold' : i < index ? 'font-medium' : 'text-muted')}>{label}</span>
              <span className="sr-only md:hidden">{label}</span>
            </li>
          ))}
        </ol>
      </Tile>
      <Tile>
        <form key={step} onSubmit={(event) => void submit(event)}>
          <div aria-live="polite" className="mb-5">
            <p className="text-xs text-muted">Step {index + 1} of {steps.length}</p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight">{title}</h2>
            <p className="mt-0.5 text-sm text-muted">{description}</p>
          </div>
          <div className="space-y-4">
            {step === 'Owner account' ? <>
              <Field label="Your name" error={submitted && !owner.name.trim() ? 'Enter your name.' : undefined}>
                {(props) => <Input {...props} autoFocus required placeholder="Full name" autoComplete="name" maxLength={80} value={owner.name} onChange={(event) => setOwner({...owner, name: event.target.value})} />}
              </Field>
              <Field label="Email" error={submitted && !validEmail ? 'Enter a valid email address.' : undefined}>
                {(props) => <Input {...props} type="email" required placeholder="you@company.com" autoComplete="email" maxLength={254} value={owner.email} onChange={(event) => setOwner({...owner, email: event.target.value})} />}
              </Field>
              <Field label="Password" hint={`At least ${PASSWORD_MIN} characters.`}>
                {(props) => <PasswordInput {...props} required autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} value={owner.password} onChange={(event) => setOwner({...owner, password: event.target.value})} />}
              </Field>
            </> : null}
            {step === 'Organization' ? <Field label="Organization name" error={submitted && !name.trim() ? 'Enter an organization name.' : undefined}>
              {(props) => <Input {...props} autoFocus required placeholder="Organization name" maxLength={MAX_ORGANIZATION_NAME} value={name} onChange={(event) => setName(event.target.value)} />}
            </Field> : null}
            {step === 'Model provider' ? <ProviderFields options={options} values={values} credentials={[]} errors={submitted ? errors : undefined} onChange={update} /> : null}
            {step === 'Indexing' ? <IndexingFields options={options} credentials={[]} values={values} errors={submitted ? errors : undefined} onChange={update} /> : null}
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
          <TileFooter className="mt-6 justify-between">
            {index > 0 || onCancel ? (
              <Button variant="outline" onClick={index > 0 ? () => goTo(index - 1) : onCancel} disabled={busy}>
                {index > 0 ? <><ArrowLeft aria-hidden /> Back</> : 'Cancel'}
              </Button>
            ) : <span />}
            <Button type="submit" loading={busy}>
              {step === 'Indexing' ? (firstRun ? 'Set up AskBase' : 'Create organization') : <>Continue <ArrowRight aria-hidden /></>}
            </Button>
          </TileFooter>
        </form>
      </Tile>
    </div>
  );
}
