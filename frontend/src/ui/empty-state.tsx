import type {ReactNode} from 'react';

/** Shown where a list or chart has nothing yet: a short message and, usually, the button that fills it. */
export function EmptyState({icon, title, description, children}: {icon?: ReactNode; title: string; description?: string; children?: ReactNode}) {
  return (
    <div className="flex flex-col items-center rounded-lg bg-surface px-5 py-14 text-center sm:py-20">
      {icon ? <div className="mb-5 grid size-14 place-items-center rounded-lg border border-primary/15 bg-primary/7 text-primary ring-6 ring-primary/4 [&_svg]:size-6">{icon}</div> : null}
      <p className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</p>
      {description ? <p className="mt-1.5 max-w-sm text-sm text-muted">{description}</p> : null}
      {children ? <div className="mt-6 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  );
}
