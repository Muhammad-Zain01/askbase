import type {ReactNode} from 'react';
import {BookOpen} from 'lucide-react';
import {Link} from 'react-router';
import {DOCS_PATH} from '@/app/routes';
import {APP_TAGLINE} from '@/app/app-info';
import {BrandLockup} from '@/app/shell/brand';

function DocumentationLink() {
  return (
    <Link to={DOCS_PATH} target="_blank" rel="noopener"
      className="focus-ring inline-flex items-center gap-2 rounded-sm text-xs font-medium hover:underline hover:underline-offset-4">
      <BookOpen className="size-4" aria-hidden /> Documentation
    </Link>
  );
}

export function SetupLayout({children}: {children: ReactNode}) {
  return (
    <main className="h-full overflow-y-auto bg-linear-to-br from-primary/6 via-background to-accent/8">
      <div className="mx-auto flex min-h-full max-w-[1120px] flex-col gap-6 px-4 py-6 sm:px-8 sm:py-10">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <BrandLockup />
          <DocumentationLink />
        </header>
        <div className="my-auto pb-4">{children}</div>
      </div>
    </main>
  );
}

export function AuthLayout({children}: {children: ReactNode}) {
  return (
    <main className="h-full overflow-y-auto bg-surface">
      <div className="grid min-h-full lg:grid-cols-2 lg:p-5">
        <div className="flex min-w-0 flex-col gap-10 pb-8 lg:py-6 lg:pr-[calc(3rem+20px)] lg:pl-12">
          <div className="relative isolate flex h-[clamp(7rem,22vh,14rem)] items-start justify-between gap-2 bg-[url(/twilight.webp)] bg-cover bg-[center_60%] p-6 text-white lg:h-auto lg:bg-none lg:p-0 lg:text-fg">
            <span aria-hidden className="absolute inset-0 -z-10 bg-linear-to-b from-fg/50 to-transparent lg:hidden" />
            <BrandLockup />
            <div className="mt-1.5 lg:text-muted"><DocumentationLink /></div>
          </div>
          <section className="mx-auto my-auto w-[calc(100%-3rem)] max-w-[420px] pb-6 lg:w-full lg:pb-14">{children}</section>
        </div>
        <aside className="hidden rounded-[26px] bg-primary bg-[url(/twilight.webp)] bg-cover bg-center p-[min(5vw,8vh)] text-primary-text lg:block">
          <p className="max-w-[8em] text-[clamp(2.5rem,min(4.2vw,7vh),5rem)] leading-[1.07] font-semibold tracking-[-0.055em] text-balance">{APP_TAGLINE}.</p>
          <p className="mt-5 max-w-[24rem] text-base leading-relaxed text-white/90 xl:text-lg">
            Ask questions across your documents and websites, then follow citations to the source.
          </p>
        </aside>
      </div>
    </main>
  );
}
