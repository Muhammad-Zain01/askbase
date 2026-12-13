import {useState, type FormEvent} from 'react';
import {ArrowLeft, ArrowRight, Check} from 'lucide-react';
import {errorMessage, MAX_ORGANIZATION_NAME, PASSWORD_MAX, PASSWORD_MIN} from '@/lib/api';
import {getSetupOptions, type OrganizationSetup, type SetupOptions} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {PasswordInput} from '@/ui/password-input';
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

const DETAILS = {
  'Owner account': ['Create your owner account', 'You’ll use these details to sign in and manage your organization.'],
  Organization: ['Name your organization', 'This name appears in the sidebar for everyone on your team. You can change it later.'],
  'Model provider': ['Connect a model provider', 'Choose the service that will power chat and evaluations.'],
  Indexing: ['Set up indexing', 'Choose how to split and search your documents. The defaults work well for most collections.'],
};

export function SetupWizard(props: WizardProps) {
  const options = useResource('setup-options', getSetupOptions);
  if (options.error) return <Alert tone="danger" action={<Button variant="outline" onClick={options.reload}>Try again</Button>}>{options.error}</Alert>;
  if (!options.data) return <p role="status" className="text-sm text-muted">Loading setup…</p>;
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

  const [title, description] = DETAILS[step];
  return (
    <div className="@container">
      <div className="grid overflow-hidden rounded-3xl border border-border bg-surface shadow-pop @3xl:min-h-[580px] @3xl:grid-cols-[32%_1fr]">
        <aside className="relative isolate bg-primary bg-[url(/twilight.webp)] bg-cover bg-center p-6 text-white @3xl:p-8 @5xl:p-10">
          <div aria-hidden className="absolute inset-0 -z-10 bg-fg/50 @3xl:bg-linear-to-b @3xl:from-fg/30 @3xl:via-fg/60 @3xl:to-transparent @3xl:bg-transparent" />
          <h1 className="text-xl font-semibold tracking-tight @3xl:text-2xl">{firstRun ? 'Set up AskBase' : 'Create an organization'}</h1>
          <ol aria-label="Setup steps" className="mt-4 flex gap-2 @3xl:mt-9 @3xl:flex-col @3xl:gap-6">
            {steps.map((label, i) => (
              <li key={label} aria-current={i === index ? 'step' : undefined}
                className={cn('flex flex-1 items-center gap-3 rounded-full border-t-4 @3xl:border-0',
                  i <= index ? 'border-white' : 'border-white/35 text-white/80', i === index && 'font-semibold')}>
                <span aria-hidden className={cn('hidden size-8 shrink-0 place-items-center rounded-full border border-white/50 @3xl:grid',
                  i <= index && 'bg-white text-primary')}>
                  {i < index ? <Check className="size-4" /> : i + 1}
                </span>
                <span className="sr-only @3xl:not-sr-only">{label}</span>
              </li>
            ))}
          </ol>
        </aside>
        <form key={step} onSubmit={(event) => void submit(event)}
          className="flex min-w-0 flex-col gap-7 p-6 [--control-h:46px] @xl:p-10 @5xl:px-16 @5xl:py-12">
          <div aria-live="polite">
            <p className="text-xs font-semibold tracking-wide text-primary uppercase">Step {index + 1} of {steps.length}</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-[-0.035em] @xl:text-3xl">{title}</h2>
            <p className="mt-2 text-sm text-muted">{description}</p>
          </div>
          <div className="space-y-5">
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
            {step === 'Model provider' ? <ProviderFields options={options} values={values} configured={[]} errors={submitted ? errors : undefined} onChange={update} /> : null}
            {step === 'Indexing' ? <IndexingFields embeddingModels={options.embedding_models} values={values} errors={submitted ? errors : undefined} onChange={update} /> : null}
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
          <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            {index > 0 || onCancel ? (
              <Button variant="ghost" onClick={index > 0 ? () => goTo(index - 1) : onCancel} disabled={busy}>
                {index > 0 ? <><ArrowLeft aria-hidden /> Back</> : 'Cancel'}
              </Button>
            ) : null}
            <Button className="ml-auto px-6" type="submit" loading={busy}>
              {step === 'Indexing' ? (firstRun ? 'Set up AskBase' : 'Create organization') : <>Continue <ArrowRight aria-hidden /></>}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
