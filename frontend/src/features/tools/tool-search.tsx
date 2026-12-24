import {Search, SearchX} from 'lucide-react';
import {EmptyState} from '@/ui/empty-state';
import {Input} from '@/ui/input';

/** Filters a list of tools that is already loaded. */
export function ToolSearch({value, onChange, label = 'Search tools'}: {value: string; onChange: (value: string) => void; label?: string}) {
  return (
    <Input type="search" leading={<Search aria-hidden />} className="h-8 w-full" aria-label={label} placeholder={label}
      value={value} onChange={(event) => onChange(event.target.value)} />
  );
}

export function NoMatchingTools() {
  return <div role="status"><EmptyState icon={<SearchX aria-hidden />} title="No matching tools" description="Try another name." /></div>;
}
