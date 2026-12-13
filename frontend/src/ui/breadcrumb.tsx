import {Fragment} from 'react';
import {ChevronRight} from 'lucide-react';

export interface Crumb {
  label: string;
  onClick?: () => void;
}

/** Where you are: Workspace › Customers › Ada Lovelace. The last item is the current page. */
export function Breadcrumb({items}: {items: Crumb[]}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex items-center gap-1 text-sm">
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
                  <button type="button" onClick={item.onClick} className="focus-ring rounded-sm text-muted hover:text-fg">
                    {item.label}
                  </button>
                )}
              </li>
              {last ? null : (
                <li aria-hidden className="text-muted/60">
                  <ChevronRight className="size-3.5" />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
