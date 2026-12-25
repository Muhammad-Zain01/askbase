import type {ReactNode} from 'react';

/** Shown where a list or chart has nothing yet: a short message and, usually, the button that fills it. */
export function EmptyState({icon, title, description, children}: {icon?: ReactNode; title: string; description?: string; children?: ReactNode}) {
  return (
    <div className="flex flex-col items-center px-5 py-14 text-center">
      {icon ? <div className="mb-4 grid size-11 place-items-center rounded-full bg-primary/8 text-primary [&_svg]:size-5">{icon}</div> : null}
      <p className="text-base font-semibold [overflow-wrap:anywhere]">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-sm text-muted">{description}</p> : null}
      {children ? <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </div>
  );
}
