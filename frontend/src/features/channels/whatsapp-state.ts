import {PHONE, type WebhookState, type WhatsAppChannel} from '@/lib/api';
import {cleanPhone, contactError} from './phone-numbers';

export type WhatsAppProvider = WhatsAppChannel['provider'];
export const PROVIDER_NAME: Record<WhatsAppProvider, string> = {meta: 'Meta', twilio: 'Twilio'};

/** What connecting asks for, as typed. Each provider uses its own values and both the last two. */
export interface WhatsAppFields {
  phoneNumberId: string;
  accountId: string;
  token: string;
  secret: string;
  accountSid: string;
  authToken: string;
  number: string;
  contact: string;
  people: string;
}

export const EMPTY_WHATSAPP: WhatsAppFields = {phoneNumberId: '', accountId: '', token: '', secret: '', accountSid: '', authToken: '', number: '', contact: '', people: ''};

export function whatsAppReady(provider: WhatsAppProvider, fields: WhatsAppFields): boolean {
  const keys = provider === 'meta' ? [fields.phoneNumberId, fields.accountId, fields.token, fields.secret] : [fields.accountSid, fields.authToken, fields.number];
  return keys.every((value) => value.trim()) && !contactError(fields.contact) && (provider === 'meta' || !numberError(fields.number));
}

export const numberError = (text: string) => (!text.trim() || PHONE.test(cleanPhone(text)) ? '' : 'Enter the number with its country code, such as +14155238886.');

/** What each state of the provider's side means for the person setting it up. */
export function stateText(provider: WhatsAppProvider, state: WebhookState): string {
  const name = PROVIDER_NAME[provider];
  switch (state) {
    case 'waiting': return `Waiting for ${name}. Nothing has arrived yet.`;
    case 'verified': return `${name} has the address. Send a message to the number to finish.`;
    case 'refused': return provider === 'meta'
      ? 'Meta reached AskBase, but the app secret does not match. Copy it again from App settings → Basic and save it in Credentials.'
      : 'Twilio reached AskBase, but the signature does not match. Save the auth token again in Credentials, and check that ASKBASE_PUBLIC_URL is the address you pasted into Twilio.';
    case 'receiving': return 'Messages arrive.';
    case 'moved': return `This installation has a new address. Choose Connect to ${name}.`;
  }
}

export type Mark = 'done' | 'waiting' | 'failed';

/** The three things that must be true before people get answers. */
export function checklist({provider, registered, webhookState}: Pick<WhatsAppChannel, 'provider' | 'registered' | 'webhookState'>): {label: string; mark: Mark; detail?: string}[] {
  const received = webhookState === 'receiving';
  const problem = webhookState === 'refused' || webhookState === 'moved';
  return [
    // Twilio registers its numbers itself.
    ...(provider === 'meta' ? [{label: 'Number registered', mark: registered ? 'done' as const : 'waiting' as const, detail: registered ? undefined : 'Register it with a PIN.'}] : []),
    {label: provider === 'meta' ? 'Address confirmed by Meta' : 'Address saved in Twilio', mark: received || webhookState === 'verified' || webhookState === 'refused' ? 'done' : webhookState === 'moved' ? 'failed' : 'waiting'},
    {label: 'First message received', mark: received ? 'done' : problem ? 'failed' : 'waiting', detail: problem ? stateText(provider, webhookState) : undefined},
  ];
}
