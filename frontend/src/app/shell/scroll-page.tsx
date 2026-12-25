import type {ReactNode} from 'react';

/**
 * The body of every workspace page: white tiles close together on the grey panel. It scrolls on its own and fills the
 * panel. Pages never set their own width, so the content edges stay put when moving between them.
 */
export function ScrollPage({children}: {children: ReactNode}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="space-y-3.5 p-3.5 md:space-y-5 md:p-5">{children}</div>
    </div>
  );
}
