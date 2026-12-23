import type {LangfuseConnection, LangfuseKeys} from '@/lib/api/observability';

export const REGIONS = [
  {value: 'https://cloud.langfuse.com', label: 'Europe · cloud.langfuse.com'},
  {value: 'https://us.cloud.langfuse.com', label: 'United States · us.cloud.langfuse.com'},
  {value: 'https://jp.cloud.langfuse.com', label: 'Japan · jp.cloud.langfuse.com'},
  {value: 'https://hipaa.cloud.langfuse.com', label: 'United States, HIPAA · hipaa.cloud.langfuse.com'},
];

export interface ObservabilityValues {
  hosting: 'cloud' | 'self';
  region: string;
  address: string;
  publicKey: string;
  secretKey: string;
  enabled: boolean;
  includeContent: boolean;
}

export function savedValues(saved: LangfuseConnection | null): ObservabilityValues {
  const cloud = !saved || REGIONS.some((region) => region.value === saved.baseUrl);
  return {
    hosting: cloud ? 'cloud' : 'self',
    region: saved && cloud ? saved.baseUrl : REGIONS[0]!.value,
    address: saved && !cloud ? saved.baseUrl : '',
    publicKey: saved?.publicKey ?? '',
    secretKey: '',
    enabled: saved?.enabled ?? true,
    includeContent: saved?.includeContent ?? false,
  };
}

export const keysOf = (values: ObservabilityValues): LangfuseKeys => ({
  baseUrl: values.hosting === 'cloud' ? values.region : values.address.trim(),
  publicKey: values.publicKey.trim(),
  secretKey: values.secretKey.trim(),
});

/** The address or a key differs from the saved ones, so saving tests them and needs the secret key. */
export function keysChanged(saved: LangfuseConnection | null, values: ObservabilityValues): boolean {
  const next = keysOf(values);
  return !saved || next.baseUrl !== saved.baseUrl || next.publicKey !== saved.publicKey || next.secretKey !== '';
}

export function isEdited(saved: LangfuseConnection | null, values: ObservabilityValues): boolean {
  const before = savedValues(saved);
  return saved
    ? keysChanged(saved, values) || values.enabled !== saved.enabled || values.includeContent !== saved.includeContent
    : (Object.keys(before) as (keyof ObservabilityValues)[]).some((name) => values[name] !== before[name]);
}

export type ObservabilityErrors = Partial<Record<'address' | 'publicKey' | 'secretKey', string>>;

export function validate(saved: LangfuseConnection | null, values: ObservabilityValues): ObservabilityErrors {
  const errors: ObservabilityErrors = {};
  if (!keysChanged(saved, values)) return errors;
  const next = keysOf(values);
  if (values.hosting === 'self' && !/^https?:\/\/[^/?#@\s]+\/?$/i.test(next.baseUrl)) {
    errors.address = 'Enter the base URL only, such as https://langfuse.example.com.';
  }
  if (!next.publicKey) errors.publicKey = 'Enter the public key.';
  if (!next.secretKey) {
    errors.secretKey = saved ? 'Enter the secret key again. The saved one is only used with the saved address and public key.' : 'Enter the secret key.';
  }
  return errors;
}

export function statusOf(saved: LangfuseConnection): {tone: 'success' | 'warning' | 'neutral'; label: string} {
  if (!saved.enabled) return {tone: 'neutral', label: 'Off'};
  return saved.lastError ? {tone: 'warning', label: 'Needs attention'} : {tone: 'success', label: 'Connected'};
}
