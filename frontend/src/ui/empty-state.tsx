import type {ReactNode} from 'react';

/** Shown where a list or chart has nothing yet: a short message and, usually, the button that fills it. */
export function EmptyState({icon, title, description, children}: {icon?: ReactNode; title: string; description?: string; children?: ReactNode}) {
  return (
    <div className="flex flex-col items-center px-5 py-12 text-center">
      {icon ? <div className="bevel-neutral mb-3 grid size-9 place-items-center rounded-md text-muted [&_svg]:size-4">{icon}</div> : null}
      <p className="text-base font-semibold [overflow-wrap:anywhere]">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted">{description}</p> : null}
      {children ? <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  );
}
