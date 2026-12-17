import type {ReactNode} from 'react';

/** The usual page body: scrolls on its own, centred, with the standard gutters. */
export function ScrollPage({children}: {children: ReactNode}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1240px] space-y-6 px-4 pt-6 pb-14 sm:px-8 sm:pt-8">{children}</div>
    </div>
  );
}
