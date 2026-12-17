import type {Release} from '@/lib/api/releases';
import type {SelectOption} from '@/ui/select';

/** What a question is answered from, as the backend names it: the draft, `latest`, or a release such as `r2`. */
export type Target = string;

export const DRAFT: Target = 'draft';

export const releaseTarget = (number: number): Target => `r${number}`;

/** "Draft", or "Release 2" for `r2`. */
export function targetLabel(target: Target): string {
  if (target === 'latest') return 'Latest';
  return target === DRAFT ? 'Draft' : `Release ${target.replace(/^r/, '')}`;
}

export function releaseLabel(release: Release): string {
  return release.name ? `${release.name} (#${release.number})` : `Release ${release.number}`;
}

/** The draft and every release, newest first, marking the newest. */
export function targetOptions(releases: Release[]): SelectOption[] {
  return [
    {value: DRAFT, label: 'Draft', detail: 'working copy'},
    ...releases.map((release, index) => ({value: releaseTarget(release.number), label: releaseLabel(release), ...(index === 0 ? {detail: 'latest'} : {})})),
  ];
}
