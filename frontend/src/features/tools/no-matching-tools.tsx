import {SearchX} from 'lucide-react';
import {EmptyState} from '@/ui/empty-state';

export function NoMatchingTools() {
  return <div role="status"><EmptyState icon={<SearchX aria-hidden />} title="No matching tools" description="Try another name." /></div>;
}
