import {Select} from '@/ui/select';
import {useReleases} from './use-releases';
import {targetOptions, type Target} from './target';

/** Chooses what to ask: the draft or one of the releases. The newest release is marked. */
export function TargetSelect({value, onValueChange, ...props}: {value: Target; onValueChange: (target: Target) => void; id?: string; className?: string; 'aria-label'?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean}) {
  const releases = useReleases();
  return <Select {...props} value={value} onValueChange={onValueChange} options={targetOptions(releases.data ?? [])} />;
}
