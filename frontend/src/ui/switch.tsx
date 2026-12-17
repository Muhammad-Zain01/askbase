import type {ButtonHTMLAttributes} from 'react';

export function Switch({checked, ...props}: ButtonHTMLAttributes<HTMLButtonElement> & {checked: boolean}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="focus-ring group flex h-6 w-10 shrink-0 items-center rounded-full bg-fg/20 p-0.5 transition-colors aria-checked:bg-primary disabled:opacity-55"
      {...props}
    >
      <span className="size-5 rounded-full bg-surface shadow-xs transition-transform group-aria-checked:translate-x-4" />
    </button>
  );
}
