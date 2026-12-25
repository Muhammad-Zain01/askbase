import type {ComponentProps, ReactNode} from 'react';

/** A choice that opens the next step in a setup drawer. Keep `description` to a few words. */
export function SheetChoice({icon, logo, label, description, autoFocus, onSelect, ...props}: Omit<ComponentProps<'button'>, 'onSelect'> & {
  icon?: ReactNode;
  /** An app's own mark, which brings its own round tile. */
  logo?: ReactNode;
  label: ReactNode;
  description: string;
  onSelect?: () => void;
}) {
  return (
    <button
      type="button"
      className="focus-ring flex h-full w-full items-center gap-3 rounded-xl bg-background p-3.5 text-left transition-colors hover:bg-primary/8"
      autoFocus={autoFocus}
      onClick={onSelect}
      {...props}
    >
      {logo ? <span className="contents *:bg-surface">{logo}</span> : (
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-surface text-primary [&_svg]:size-[18px]" aria-hidden>
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{description}</span>
      </span>
    </button>
  );
}
