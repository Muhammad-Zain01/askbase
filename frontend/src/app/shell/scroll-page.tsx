import type {ReactNode} from 'react';

/**
 * The body of every workspace page: scrolls on its own and fills the panel, with one set of gutters and one gap
 * between blocks. Pages never set their own width, so the content edges stay put when moving between them.
 */
export function ScrollPage({children}: {children: ReactNode}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-6 px-4 pt-6 pb-14 sm:px-8 sm:pt-8">{children}</div>
    </div>
  );
}
