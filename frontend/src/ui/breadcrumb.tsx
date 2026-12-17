import {Fragment} from 'react';

export interface Crumb {
  label: string;
  onClick?: () => void;
}

/** Where you are: Workspace / Chat. The last item is the current page. */
export function Breadcrumb({items}: {items: Crumb[]}) {
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <Fragment key={`${item.label}-${index}`}>
              <li className="truncate">
                {last || !item.onClick ? (
                  <span className={last ? 'font-medium text-fg' : 'text-muted'} aria-current={last ? 'page' : undefined}>
                    {item.label}
                  </span>
                ) : (
                  <button type="button" onClick={item.onClick} className="focus-ring rounded-sm text-muted hover:text-primary">
                    {item.label}
                  </button>
                )}
              </li>
              {last ? null : <li aria-hidden className="text-fg/25">/</li>}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
