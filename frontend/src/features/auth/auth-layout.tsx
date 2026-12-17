import type {ReactNode} from 'react';
import {BrandLockup} from '@/app/shell/brand';
import {Card, CardContent} from '@/ui/card';

/** First-run and organization setup: a slim top bar over a centred page for the wizard. */
export function SetupLayout({children}: {children: ReactNode}) {
  return (
    <main className="flex h-full flex-col overflow-y-auto bg-background">
      <header className="flex h-12 shrink-0 items-center border-b border-border px-4 sm:px-6">
        <BrandLockup />
      </header>
      <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-center px-4 py-8">{children}</div>
    </main>
  );
}

/** Sign-in: a narrow column on the canvas with the brand above a bordered card. */
export function AuthLayout({title, description, children}: {title: string; description?: string; children: ReactNode}) {
  return (
    <main className="flex h-full flex-col items-center overflow-y-auto bg-background px-4 py-10">
      <div className="my-auto w-full max-w-[400px] space-y-6">
        <div className="flex justify-center"><BrandLockup /></div>
        <Card className="rounded-xl shadow-pop">
          <CardContent className="space-y-5 p-7">
            <div>
              <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
              {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
            </div>
            {children}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
