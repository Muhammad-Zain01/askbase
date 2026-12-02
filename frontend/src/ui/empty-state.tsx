import type {ReactNode} from 'react';

/** Shown where a list or chart has nothing yet: a short message and, usually, the button that fills it. */
export function EmptyState({icon, title, description, children}: {icon?: ReactNode; title: string; description?: string; children?: ReactNode}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {icon ? <div className="mb-3 grid size-10 place-items-center rounded-lg border border-border bg-surface text-muted shadow-xs [&_svg]:size-5">{icon}</div> : null}
      <p className="text-sm font-medium">{title}</p>
      {description ? <p className="mt-1 max-w-xs text-xs text-muted">{description}</p> : null}
      {children ? <div className="mt-4 flex gap-2">{children}</div> : null}
    </div>
  );
}
