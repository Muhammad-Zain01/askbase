import type {ReactNode} from 'react';
import {APP_NAME, APP_TAGLINE} from '@/app/app-info';

export function AuthLayout({children}: {children: ReactNode}) {
  return (
    <main className="h-full overflow-y-auto bg-surface">
      <div className="grid min-h-full grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-1">
        <aside className="relative isolate flex min-w-0 flex-col overflow-hidden bg-primary px-6 py-5 text-primary-text sm:px-10 lg:justify-between lg:p-12 xl:p-16">
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_left,white_0%,transparent_66%)] opacity-10" />
          <div aria-hidden className="pointer-events-none absolute bottom-0 right-0 -z-10 hidden size-[34rem] translate-x-1/2 translate-y-1/2 rounded-full border border-white/20 lg:block">
            <div className="absolute inset-10 rounded-full border border-white/20" />
            <div className="absolute inset-20 rounded-full border border-white/20" />
            <div className="absolute inset-30 rounded-full border border-white/20" />
          </div>
          <div className="flex items-center gap-3">
            <img src="/logo.svg" alt="" width={44} height={44} className="rounded-md ring-1 ring-white/35" />
            <span className="font-heading text-xl font-semibold tracking-tight">{APP_NAME}</span>
          </div>
          <div className="hidden max-w-sm lg:block lg:pb-[min(12vh,7rem)]">
            <p className="font-heading text-5xl leading-[1.05] font-semibold tracking-[-0.055em] text-balance xl:text-[3.375rem]">{APP_TAGLINE}.</p>
            <p className="mt-5 max-w-xs text-base leading-relaxed text-primary-text/85">
              Bring your documents and websites together in a workspace you can ask questions about.
            </p>
          </div>
        </aside>
        <div className="grid min-w-0 place-items-center px-6 py-10 sm:px-12 lg:px-16">
          <div className="w-full max-w-[32rem]">{children}</div>
        </div>
      </div>
    </main>
  );
}
