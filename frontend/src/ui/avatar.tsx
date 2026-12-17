import {cn} from '@/lib/cn';

/** Initials for an already named person or organization, in a round tile. */
export function Avatar({name, size = 'md', className}: {name: string; size?: 'sm' | 'md'; className?: string}) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words.at(-1) : ''].map(word => Array.from(word ?? '')[0]).join('');
  return (
    <span aria-hidden className={cn('grid shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary uppercase', size === 'sm' ? 'size-6 text-2xs' : 'size-8 text-xs', className)}>
      {initials}
    </span>
  );
}
