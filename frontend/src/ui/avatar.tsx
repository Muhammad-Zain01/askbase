import {cn} from '@/lib/cn';

/** Initials for an already named person or organization, in a small square tile. */
export function Avatar({name, size = 'md', className}: {name: string; size?: 'sm' | 'md'; className?: string}) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words.at(-1) : ''].map(word => Array.from(word ?? '')[0]).join('');
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-md bg-fg/8 font-semibold text-fg/75 uppercase ring-1 ring-inset ring-fg/8', size === 'sm' ? 'size-5 text-[9px]' : 'size-7 text-2xs', className)}>
      {initials}
    </span>
  );
}
