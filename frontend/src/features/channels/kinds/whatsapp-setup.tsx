import {CircleCheck, CircleDashed, Cloud, MessageSquare, TriangleAlert} from 'lucide-react';
import {useEffect, useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {listChannels, registerNumber, type WhatsAppChannel} from '@/lib/api';
import {cn} from '@/lib/cn';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {SheetChoice} from '@/ui/sheet-choice';
import {CopyField} from '../copy-field';
import {contactError} from '../phone-numbers';
import {Instructions, OutsideLink, Term} from '../setup-steps';
import {useSectionSave} from '../use-section-save';
import {watch} from '../watch';
import {checklist, numberError, PROVIDER_NAME, type Mark, type WhatsAppFields, type WhatsAppProvider} from '../whatsapp-state';

const POLICY = 'https://whatsappbusiness.com/policy/';
const TWILIO = 'https://console.twilio.com/';
const APPS = 'https://developers.facebook.com/apps/';
const CONTACT_INFO = 'WhatsApp asks businesses that automate replies to offer a way to reach a person. The assistant gives this to people who ask for one or whom it cannot help.';
const PHONES_HINT = 'Separate numbers like +15551234567 with commas. Leave this blank to answer everyone who messages the number.';
const PHONES_INFO = 'Someone who hides their number behind a username cannot be matched. Numbers from Brazil and Mexico match with or without WhatsApp’s extra digit.';

/** The first choice: who carries the messages between WhatsApp and AskBase. */
export function WhatsAppProviderChoice({onSelect}: {onSelect: (provider: WhatsAppProvider) => void}) {
  return (
    <div className="space-y-2">
      <SheetChoice autoFocus icon={<Cloud />} label="Meta" description="Recommended. Directly from WhatsApp’s owner." onSelect={() => onSelect('meta')} />
      <SheetChoice icon={<MessageSquare />} label="Twilio" description="Has a sandbox to try first. Adds its own price to Meta’s." onSelect={() => onSelect('twilio')} />
    </div>
  );
}

export function TwilioPrepareSteps() {
  return (
    <>
      <Alert tone="warning" title="Before you start">
        <ul className="list-disc space-y-1 pl-4">
          <li>Your own number stops working in the WhatsApp app, so your team cannot reply from there. The sandbox has a number of its own.</li>
          <li>Twilio must be able to reach AskBase at a public HTTPS address.</li>
          <li>Twilio and Meta both charge for messages past their free allowance.</li>
          <li><OutsideLink href={POLICY}>WhatsApp’s rules</OutsideLink> ask for a published privacy policy and contact details in your business profile, and do not allow some industries.</li>
        </ul>
      </Alert>
      <Instructions items={[
        {title: 'Choose a number', body: <p>In the <OutsideLink href={TWILIO}>Twilio Console</OutsideLink>, register your number as a WhatsApp sender. To only try it, open the WhatsApp sandbox instead and join it from your phone.</p>},
        {title: 'Copy the account values', body: <p>On the Console’s first page, find <Term>Account SID</Term> and <Term>Auth Token</Term>. An API key does not work here, because Twilio signs its messages with the auth token.</p>},
      ]} />
    </>
  );
}

export function WhatsAppPrepareSteps() {
  return (
    <>
      <Alert tone="warning" title="Before you start">
        <ul className="list-disc space-y-1 pl-4">
          <li>The number stops working in the WhatsApp app, so your team cannot reply from there.</li>
          <li>A number that is already used in WhatsApp must be deleted there first.</li>
          <li>Meta must be able to reach AskBase at a public HTTPS address.</li>
          <li>Meta charges for replies past its free allowance.</li>
          <li><OutsideLink href={POLICY}>WhatsApp’s rules</OutsideLink> ask for a published privacy policy and contact details in your business profile, and do not allow some industries.</li>
        </ul>
      </Alert>
      <Instructions items={[
        {title: 'Create a Meta app', body: <p>Go to <OutsideLink href={APPS}>developers.facebook.com/apps</OutsideLink>, choose <Term>Create app</Term> and pick the WhatsApp use case.</p>},
        {title: 'Choose a number', body: <p>Open <Term>API Setup</Term> under WhatsApp. Use Meta’s test number to try it, or add your own. Your own number is a separate channel here, so the test number is only for trying it.</p>},
        {title: 'Create an access token', body: <p>In <OutsideLink href="https://business.facebook.com/settings/system-users">Business settings → System users</OutsideLink>, add a system user, give it the app and the WhatsApp account, then choose <Term>Generate token</Term>. Select <Term>whatsapp_business_messaging</Term> and <Term>whatsapp_business_management</Term>, and <Term>Never</Term> for its expiry if offered. The token on the API Setup page stops working after a day.</p>},
      ]} />
    </>
  );
}

export function MetaConnectionFields({value, error, onChange}: {value: WhatsAppFields; error: string; onChange: (patch: Partial<WhatsAppFields>) => void}) {
  return (
    <>
      <Field label="Phone number ID" hint="On the API Setup page, under the number. It is not the phone number itself.">
        {(props) => <Input {...props} value={value.phoneNumberId} inputMode="numeric" autoComplete="off" onChange={(event) => onChange({phoneNumberId: event.target.value})} />}
      </Field>
      <Field label="WhatsApp Business Account ID" hint="On the same page, beside the phone number ID.">
        {(props) => <Input {...props} value={value.accountId} inputMode="numeric" autoComplete="off" onChange={(event) => onChange({accountId: event.target.value})} />}
      </Field>
      <Field label="Access token" hint="The system user token from the step before.">
        {(props) => <PasswordInput {...props} value={value.token} autoComplete="off" onChange={(event) => onChange({token: event.target.value})} />}
      </Field>
      <Field label="App secret" hint="In your Meta app under App settings → Basic. Choose Show.">
        {(props) => <PasswordInput {...props} value={value.secret} autoComplete="off" onChange={(event) => onChange({secret: event.target.value})} />}
      </Field>
      <PeopleFields value={value} error={error} onChange={onChange} />
    </>
  );
}

export function TwilioConnectionFields({value, error, onChange}: {value: WhatsAppFields; error: string; onChange: (patch: Partial<WhatsAppFields>) => void}) {
  return (
    <>
      <Field label="Account SID" hint="It starts with AC.">
        {(props) => <Input {...props} value={value.accountSid} autoComplete="off" onChange={(event) => onChange({accountSid: event.target.value})} />}
      </Field>
      <Field label="Auth token" hint="Beside the Account SID. Choose Show.">
        {(props) => <PasswordInput {...props} value={value.authToken} autoComplete="off" onChange={(event) => onChange({authToken: event.target.value})} />}
      </Field>
      <Field label="WhatsApp number" hint="The sender’s number, or the sandbox’s, with its country code." error={numberError(value.number) || undefined}>
        {(props) => <Input {...props} value={value.number} inputMode="tel" autoComplete="off" placeholder="+14155238886" onChange={(event) => onChange({number: event.target.value})} />}
      </Field>
      <PeopleFields value={value} error={error} onChange={onChange} />
    </>
  );
}

function PeopleFields({value, error, onChange}: {value: WhatsAppFields; error: string; onChange: (patch: Partial<WhatsAppFields>) => void}) {
  return (
    <>
      <ContactField value={value.contact} error={value.contact ? contactError(value.contact) : ''} onChange={(contact) => onChange({contact})} />
      <PhonesField value={value.people} error={error} onChange={(people) => onChange({people})} />
    </>
  );
}

export function ContactField({value, error, onChange}: {value: string; error: string; onChange: (value: string) => void}) {
  return (
    <Field label="Human contact" info={CONTACT_INFO} hint="An email address, a phone number with the country code, or a page such as https://example.com/contact." error={error || undefined}>
      {(props) => <Input {...props} value={value} autoComplete="off" maxLength={254} placeholder="help@example.com" onChange={(event) => onChange(event.target.value)} />}
    </Field>
  );
}

export function PhonesField({value, error, onChange}: {value: string; error: string; onChange: (value: string) => void}) {
  return (
    <Field label="Allowed phone numbers" optional info={PHONES_INFO} hint={PHONES_HINT} error={error || undefined}>
      {(props) => <Input {...props} value={value} autoComplete="off" placeholder="+15551234567, +447700900123" onChange={(event) => onChange(event.target.value)} />}
    </Field>
  );
}

/** Registers the number with its PIN. Not a form of its own, since the setup drawer already is one. */
export function RegisterNumber({channel, onChanged}: {channel: WhatsAppChannel; onChanged: (channel: WhatsAppChannel) => void}) {
  const orgId = useOrgId();
  const [pin, setPin] = useState('');
  const save = useSectionSave();
  const valid = /^\d{6}$/.test(pin);
  const register = () => void save.run(async () => { onChanged(await registerNumber(orgId, channel.id, pin) as WhatsAppChannel); setPin(''); });
  return (
    <div className="space-y-3">
      <Field label="Six-digit PIN" hint="Choose a PIN and keep it somewhere safe: AskBase does not store it. If this number already has a PIN, enter that one.">
        {(props) => (
          <div className="flex gap-2">
            <Input {...props} className="max-w-40 font-mono" value={pin} inputMode="numeric" autoComplete="off" maxLength={6}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ''))}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (valid) register(); } }} />
            <Button variant="outline" disabled={!valid} loading={save.saving} onClick={register}>Register number</Button>
          </div>
        )}
      </Field>
      {save.error && <Alert tone="danger" title="The number was not registered">{save.error}</Alert>}
    </div>
  );
}

const MARKS: Record<Mark, {icon: typeof CircleCheck; className: string; label: string}> = {
  done: {icon: CircleCheck, className: 'text-success', label: 'Done'},
  waiting: {icon: CircleDashed, className: 'text-muted', label: 'Waiting'},
  failed: {icon: TriangleAlert, className: 'text-warning', label: 'Needs attention'},
};

export function WhatsAppChecklist({channel}: {channel: WhatsAppChannel}) {
  return (
    <ul aria-label="Connection progress" aria-live="polite" className="space-y-2.5 rounded-xl bg-background p-4">
      {checklist(channel).map(({label, mark, detail}) => {
        const {icon: Icon, className, label: state} = MARKS[mark];
        return (
          <li key={label} className="flex items-start gap-2.5 text-sm">
            <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', className)} />
            <span className="min-w-0">
              <span className="font-medium">{label}</span> <span className="sr-only">{state}.</span>
              {detail && <span className="block text-xs text-muted">{detail}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function NoPublicAddress({provider}: {provider: WhatsAppProvider}) {
  return (
    <Alert tone="warning" title="No public address">
      Set ASKBASE_PUBLIC_URL to the HTTPS address of this installation and restart AskBase. Then open this channel’s page and choose Connect to {PROVIDER_NAME[provider]}.
    </Alert>
  );
}

/** What is left to do on the provider's side. The labels are the ones its dashboard shows. */
export function WebhookSteps({channel}: {channel: WhatsAppChannel}) {
  if (channel.provider === 'twilio') return (
    <Instructions items={[
      {title: 'Check the address in Twilio', body: <>
        <p>AskBase saves it for a registered sender. For the sandbox, open <Term>Sandbox settings</Term> in the <OutsideLink href={TWILIO}>Twilio Console</OutsideLink> and paste it under <Term>When a message comes in</Term>, with the method <Term>POST</Term>.</p>
        {channel.webhookUrl && <CopyField label="Address" value={channel.webhookUrl} />}
      </>},
      {title: 'Send a message to the number', body: <p>Write to {channel.number} from your phone. In the sandbox, only people who joined it get an answer. Answers start once this channel is on.</p>},
    ]} />
  );
  return (
    <Instructions items={[
      {title: 'Paste the address into Meta', body: <>
        <p>In your app at <OutsideLink href={APPS}>developers.facebook.com/apps</OutsideLink>, open <Term>Configuration</Term> under WhatsApp and edit the webhook. Paste both values, then choose <Term>Verify and save</Term>.</p>
        {channel.webhookUrl && <CopyField label="Callback URL" value={channel.webhookUrl} />}
        <CopyField label="Verify token" value={channel.verifyToken} />
      </>},
      {title: 'Subscribe to messages', body: <p>On the same page, find <Term>messages</Term> in the list of webhook fields and switch it on.</p>},
      {title: 'Publish the app', body: <p>Meta does not send every message while the app is in development. Publish it when you connect your own number.</p>},
      {title: 'Send a message to the number', body: <p>Write to {channel.number} from your phone. Answers start once this channel is on.</p>},
    ]} />
  );
}

/** The last step of connecting: what is left in Meta, and what has already worked. It asks for news while it is open. */
export function WhatsAppFinishStep({channel, onChanged}: {channel: WhatsAppChannel; onChanged: (channel: WhatsAppChannel) => void}) {
  const orgId = useOrgId();
  const finished = channel.registered && channel.webhookState === 'receiving';
  useEffect(() => {
    if (finished) return;
    return watch({
      read: (signal) => listChannels(orgId, signal),
      done: (channels) => {
        const found = channels.find((item) => item.id === channel.id);
        if (found?.kind === 'whatsapp') onChanged(found);
        return !found;
      },
      visible: () => document.visibilityState === 'visible',
    });
    // One loop for as long as the step is open and unfinished. A new row must not start another.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, channel.id, finished]);
  return (
    <>
      <WhatsAppChecklist channel={channel} />
      {!channel.webhookUrl ? <NoPublicAddress provider={channel.provider} /> : channel.error && <Alert tone="warning" title={`${PROVIDER_NAME[channel.provider]} was not told where to send messages`}>{channel.error}</Alert>}
      {!channel.registered && <RegisterNumber channel={channel} onChanged={onChanged} />}
      <WebhookSteps channel={channel} />
    </>
  );
}
