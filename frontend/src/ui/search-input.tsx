import {Search} from 'lucide-react';
import {cn} from '@/lib/cn';
import {Input} from './input';

/** The round search field of a toolbar. It takes what is left of the line, up to 256px. */
export function SearchInput({label, value, onChange, className}: {label: string; value: string; onChange: (value: string) => void; className?: string}) {
  return (
    <Input type="search" leading={<Search aria-hidden />} aria-label={label} placeholder={label} className={cn('min-w-40 flex-1 rounded-full sm:max-w-64', className)}
      value={value} onChange={(event) => onChange(event.target.value)} />
  );
}
