import type {ButtonHTMLAttributes} from 'react';

export function Switch({checked, ...props}: ButtonHTMLAttributes<HTMLButtonElement> & {checked: boolean}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="focus-ring group flex h-5 w-9 shrink-0 items-center rounded-md bg-fg/25 p-0.5 transition-colors aria-checked:bg-primary disabled:opacity-55"
      {...props}
    >
      <span className="size-4 rounded-sm bg-surface transition-transform group-aria-checked:translate-x-4" />
    </button>
  );
}
