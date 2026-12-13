import type {ReactNode} from 'react';

/** The usual page body: scrolls on its own, centred, with the standard gutters. */
export function ScrollPage({children}: {children: ReactNode}) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1240px] space-y-5 px-4 pt-5 pb-12 sm:px-6">{children}</div>
    </div>
  );
}
