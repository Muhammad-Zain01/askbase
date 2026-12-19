import {Select} from '@/ui/select';
import {useVersions} from './use-versions';
import {targetOptions, type Target} from './target';

/** Chooses what to ask: the draft or one of the versions. The newest version is marked. */
export function TargetSelect({value, onValueChange, ...props}: {value: Target; onValueChange: (target: Target) => void; id?: string; className?: string; 'aria-label'?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean}) {
  const versions = useVersions();
  return <Select {...props} value={value} onValueChange={onValueChange} options={targetOptions(versions.data ?? [])} />;
}
