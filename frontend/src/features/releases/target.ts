import type {Release} from '@/lib/api/releases';
import type {SelectOption} from '@/ui/select';

/** What a question is answered from, as the backend names it: the draft, or a release such as `r2`. */
export type Target = string;

export const DRAFT: Target = 'draft';

export const releaseTarget = (number: number): Target => `r${number}`;

/** "Draft", or "Release 2" for `r2`. */
export function targetLabel(target: Target): string {
  return target === DRAFT ? 'Draft' : `Release ${target.replace(/^r/, '')}`;
}

/** The draft and every release, newest first, marking the live one. */
export function targetOptions(releases: Release[]): SelectOption[] {
  return [
    {value: DRAFT, label: 'Draft', detail: 'working copy'},
    ...releases.map((release) => ({value: releaseTarget(release.number), label: `Release ${release.number}`, ...(release.live ? {detail: 'live'} : {})})),
  ];
}
