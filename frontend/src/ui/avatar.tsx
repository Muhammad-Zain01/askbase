/** Initials for an already named person. */
export function Avatar({name}: {name: string}) {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words.at(-1) : ''].map(word => Array.from(word ?? '')[0]).join('');
  return (
    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-primary/12 text-xs font-semibold text-primary uppercase">
      {initials}
    </span>
  );
}
