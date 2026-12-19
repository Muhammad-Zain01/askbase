import type {Version} from '@/lib/api/versions';
import type {SelectOption} from '@/ui/select';

/** What a question is answered from, as the backend names it: the draft, `latest`, or a version such as `v2`. */
export type Target = string;

export const DRAFT: Target = 'draft';

export const versionTarget = (number: number): Target => `v${number}`;

/** "Draft", or "Version 2" for `v2`. */
export function targetLabel(target: Target): string {
  if (target === 'latest') return 'Latest';
  return target === DRAFT ? 'Draft' : `Version ${target.replace(/^v/, '')}`;
}

export function versionLabel(version: Version): string {
  return `${version.name} (#${version.number})`;
}

/** The draft and every version, newest first, marking the newest. */
export function targetOptions(versions: Version[]): SelectOption[] {
  return [
    {value: DRAFT, label: 'Draft', detail: 'working copy'},
    ...versions.map((version, index) => ({value: versionTarget(version.number), label: versionLabel(version), ...(index === 0 ? {detail: 'latest'} : {})})),
  ];
}
