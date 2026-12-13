import type {ReactNode} from 'react';

/** The usual page body: scrolls on its own, centred, with the standard gutters. */
export function ScrollPage({children}: {children: ReactNode}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1360px] space-y-6 px-4 pt-6 pb-16 sm:px-7 sm:pt-8 xl:space-y-8 xl:px-12 xl:pt-10">{children}</div>
    </div>
  );
}
