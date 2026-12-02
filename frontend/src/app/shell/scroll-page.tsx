import type {ReactNode} from 'react';

/** The usual page body: scrolls on its own, centred, with the standard gutters. */
export function ScrollPage({children}: {children: ReactNode}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1180px] space-y-6 px-4 pb-12 pt-7 sm:px-8">{children}</div>
    </div>
  );
}
