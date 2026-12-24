import {ChevronRight} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';

/** A choice that opens the next step in a setup drawer. */
export function SheetChoice({icon, logo, label, description, autoFocus, onSelect, ...props}: Omit<ComponentProps<'button'>, 'onSelect'> & {
  icon?: ReactNode;
  /** An app's own mark, which brings its own tile. */
  logo?: ReactNode;
  label: ReactNode;
  description: string;
  onSelect?: () => void;
}) {
  return (
    <button
      type="button"
      className="focus-ring group flex w-full items-center gap-3.5 rounded-lg border border-border p-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5"
      autoFocus={autoFocus}
      onClick={onSelect}
      {...props}
    >
      {logo ?? (
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/8 text-primary [&_svg]:size-5" aria-hidden>
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium">{label}</span>
        <span className="mt-0.5 block text-xs text-muted">{description}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
    </button>
  );
}
