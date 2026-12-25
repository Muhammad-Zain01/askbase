import type {ReactNode} from 'react';
import {BrandLockup} from '@/app/shell/brand';
import {Tile} from '@/ui/tile';

/** Pages outside the workspace: the desk with one grey panel, like the workspace itself, and the brand above the content. */
function Panel({width, children}: {width: string; children: ReactNode}) {
  return (
    <div className="h-full bg-desk p-2 md:p-3">
      <main className="flex h-full flex-col items-center overflow-y-auto rounded-2xl bg-background px-3 py-8 md:px-6">
        <div className={`my-auto w-full space-y-6 ${width}`}>
          <div className="flex justify-center"><BrandLockup /></div>
          {children}
        </div>
      </main>
    </div>
  );
}

/** First-run and organization setup, around the wizard. */
export const SetupLayout = ({children}: {children: ReactNode}) => <Panel width="max-w-3xl">{children}</Panel>;

/** Sign-in and notices: one narrow tile. */
export function AuthLayout({title, description, children}: {title: string; description?: string; children: ReactNode}) {
  return (
    <Panel width="max-w-100">
      <Tile className="gap-5 [--pad:20px] md:[--pad:28px]">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
        </div>
        {children}
      </Tile>
    </Panel>
  );
}
