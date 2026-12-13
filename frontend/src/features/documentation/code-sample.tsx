import {Copy} from 'lucide-react';
import {Button} from '@/ui/button';
import {toast} from '@/ui/toast';

export function CodeSample({label, children}: {label: string; children: string}) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(children);
      toast('Copied');
    } catch {
      toast.error('Select the example and copy it manually.');
    }
  }

  return (
    <figure className="overflow-hidden rounded-md bg-[#1c1b32] text-white">
      <figcaption className="flex items-center justify-between border-b border-white/10 bg-white/5 py-2 pr-3 pl-5 text-xs font-medium text-white/80">
        {label}
        <Button size="xs" variant="ghost" className="text-white/80 hover:bg-white/10 hover:text-white" onClick={copy}>
          <Copy aria-hidden /> Copy
        </Button>
      </figcaption>
      <pre tabIndex={0} className="focus-ring overflow-x-auto p-5 font-mono text-[13px] leading-6">{children}</pre>
    </figure>
  );
}
