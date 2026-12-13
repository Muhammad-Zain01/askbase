import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {DOCS_PATH} from '@/app/routes';
import {BrandLockup} from '@/app/shell/brand';
import {Card, CardContent} from '@/ui/card';

function DocumentationLink() {
  return (
    <Link to={DOCS_PATH} target="_blank" rel="noopener" className="focus-ring rounded-sm text-xs font-medium text-muted hover:text-fg hover:underline hover:underline-offset-4">
      Documentation
    </Link>
  );
}

/** First-run and organization setup: a slim top bar over a centred page for the wizard. */
export function SetupLayout({children}: {children: ReactNode}) {
  return (
    <main className="flex h-full flex-col overflow-y-auto bg-background">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4 sm:px-6">
        <BrandLockup />
        <DocumentationLink />
      </header>
      <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-center px-4 py-8">{children}</div>
    </main>
  );
}

/** Sign-in: a narrow column on the canvas with the brand above a bordered card. */
export function AuthLayout({title, description, children}: {title: string; description?: string; children: ReactNode}) {
  return (
    <main className="flex h-full flex-col items-center overflow-y-auto bg-background px-4 py-10">
      <div className="my-auto w-full max-w-[360px] space-y-5">
        <div className="flex justify-center"><BrandLockup /></div>
        <Card>
          <CardContent className="space-y-4">
            <div>
              <h1 className="text-base font-semibold tracking-[-0.01em]">{title}</h1>
              {description ? <p className="mt-0.5 text-sm text-muted">{description}</p> : null}
            </div>
            {children}
          </CardContent>
        </Card>
        <p className="text-center text-xs text-muted">Need help? Read the <DocumentationLink />.</p>
      </div>
    </main>
  );
}
