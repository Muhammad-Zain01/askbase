import {ArrowLeft, ArrowRight, ArrowUpRight, Menu, Search} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {Link, useLocation, useParams} from 'react-router';
import {apiGuides} from '@/features/documentation/api';
import {groups, guidePath, type Guide} from '@/features/documentation/guide';
import {guides} from '@/features/documentation/guides';
import {cn} from '@/lib/cn';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Input} from '@/ui/input';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {DOCS_PATH, HOME_PATH} from '../routes';
import {BrandLockup} from '../shell/brand';

const pages = [...guides, ...apiGuides];

function Topics({current, onNavigate}: {current?: Guide; onNavigate?: () => void}) {
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const results = pages.filter(page =>
    [page.label, page.group, page.title, page.summary, ...page.sections.map(s => s.title)]
      .some(text => text.toLowerCase().includes(term)),
  );

  return (
    <nav aria-label="Documentation" className="space-y-6">
      <Input type="search" aria-label="Search topics" placeholder="Search topics" leading={<Search aria-hidden />}
        value={query} onChange={event => setQuery(event.target.value)} />
      {results.length === 0 && <p role="status" className="px-2 text-muted">No matching topics.</p>}
      {groups.map(group => {
        const topics = results.filter(page => page.group === group);
        return topics.length > 0 && (
          <div key={group}>
            <h2 className="mb-2 px-3 text-xs font-semibold">{group}</h2>
            <ul className="space-y-1">
              {topics.map(page => (
                <li key={page.slug}>
                  <Link to={guidePath(page.slug)} onClick={onNavigate} aria-current={page === current ? 'page' : undefined}
                    className={cn('focus-ring flex items-center gap-3 rounded-md px-3 py-2.5 transition-colors',
                      page === current ? 'bg-primary/9 font-medium text-primary' : 'text-muted hover:bg-surface-alt hover:text-fg')}>
                    <page.icon className="size-4.5" aria-hidden /> {page.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

function DocsHeader({current}: {current?: Guide}) {
  const [open, setOpen] = useState(false);
  return (
    <header className="shrink-0 border-b border-border">
      <div className="mx-auto flex h-16 max-w-[1480px] items-center gap-2 px-3 sm:h-18 sm:gap-5 sm:px-7">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button aria-label="Open documentation menu" size="icon-sm" variant="ghost" className="md:hidden"><Menu aria-hidden /></Button>
          </SheetTrigger>
          <SheetContent title="Documentation" className="right-auto left-0 w-[min(19rem,90%)] border-r border-l-0 sm:rounded-l-none sm:rounded-r-lg">
            <Topics current={current} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <Link to={DOCS_PATH} className="focus-ring flex items-center gap-5 rounded-md">
          <BrandLockup />
          <span className="hidden border-l border-border pl-5 text-base font-medium text-muted sm:inline">Documentation</span>
        </Link>
        <Link to={HOME_PATH} className={cn(buttonVariants({variant: 'outline', size: 'sm'}), 'ml-auto')}>
          <span className="sm:hidden">Open app</span><span className="hidden sm:inline">Open AskBase</span><ArrowUpRight aria-hidden />
        </Link>
      </div>
    </header>
  );
}

function Article({page}: {page: Guide}) {
  const index = pages.indexOf(page);
  const previous = pages[index - 1];
  const next = pages[index + 1];
  return (
    <article className="mx-auto w-full min-w-0 max-w-[720px]">
      <p className="mb-3 text-sm font-semibold text-primary">{page.group}</p>
      <h1 className="text-3xl font-semibold tracking-[-0.04em] sm:text-[2.5rem] sm:leading-tight">{page.title}</h1>
      <p className="mt-4 text-base leading-7 text-muted sm:text-lg sm:leading-8">{page.summary}</p>
      {page.sections.map(section => (
        <section key={section.id} id={section.id} className="mt-10 scroll-mt-8">
          <h2 className="mb-4 text-[22px] leading-7 font-semibold tracking-tight">
            <Link to={`#${section.id}`} className="focus-ring rounded-sm hover:text-primary">{section.title}</Link>
          </h2>
          <div className="space-y-4 text-base leading-7 wrap-anywhere text-fg/80
            [&_code]:rounded-sm [&_code]:bg-surface-alt [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-sm
            [&_ol]:list-decimal [&_ol]:space-y-3 [&_ol]:pl-5 [&_li]:pl-1 [&_li::marker]:font-medium [&_li::marker]:text-primary
            [&_p_a]:font-medium [&_p_a]:text-primary [&_li_a]:font-medium [&_li_a]:text-primary [&_a:hover]:underline [&_strong]:font-semibold [&_strong]:text-fg">
            {section.body}
          </div>
        </section>
      ))}
      <nav aria-label="More topics" className="mt-12 flex items-center justify-between gap-6 border-t border-border pt-6 font-medium">
        {previous && <Link className="focus-ring flex items-center gap-2 hover:text-primary" to={guidePath(previous.slug)}>
          <ArrowLeft className="size-4 shrink-0" aria-hidden />{previous.label}
        </Link>}
        {next && <Link className="focus-ring ml-auto flex items-center gap-2 text-right text-primary hover:underline" to={guidePath(next.slug)}>
          {next.label}<ArrowRight className="size-4 shrink-0" aria-hidden />
        </Link>}
      </nav>
    </article>
  );
}

// Public route. Keep this tree independent of AuthGate and the workspace providers.
export function Component() {
  const slug = (useParams()['*'] ?? '').replace(/\/+$/, '');
  const page = pages.find(item => item.slug === slug);
  const {hash, key} = useLocation();
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    const original = document.title;
    document.title = `${page?.label ?? 'Page not found'} · AskBase Documentation`;
    return () => { document.title = original; };
  }, [page]);

  useEffect(() => {
    const section = page?.sections.find(item => `#${item.id}` === hash);
    if (section) document.getElementById(section.id)?.scrollIntoView();
    else main.current?.scrollTo(0, 0);
  }, [page, hash, key]);

  return (
    <div className="flex h-full flex-col bg-surface">
      <DocsHeader current={page} />
      <div className="mx-auto flex min-h-0 w-full max-w-[1480px] flex-1">
        <aside className="hidden w-64 shrink-0 overflow-y-auto border-r border-border px-5 py-6 md:block lg:w-72 lg:px-7">
          <Topics current={page} />
        </aside>
        <main ref={main} className="min-w-0 flex-1 overflow-y-auto px-5 py-8 sm:px-10 sm:py-12 lg:px-14 xl:px-16">
          {page ? <Article page={page} /> : (
            <div className="space-y-4">
              <h1 className="text-3xl font-semibold tracking-tight">Page not found</h1>
              <Link to={DOCS_PATH} className="text-primary hover:underline">Back to documentation</Link>
            </div>
          )}
        </main>
        {page && (
          <nav aria-label="On this page" className="hidden w-56 shrink-0 overflow-y-auto px-5 py-12 xl:block">
            <h2 className="mb-4 text-xs font-semibold">On this page</h2>
            {page.sections.map(({id, title}) => (
              <Link key={id} to={`#${id}`} className={cn('focus-ring block border-l py-1.5 pl-4 text-xs hover:text-primary',
                hash === `#${id}` ? 'border-primary font-medium text-primary' : 'border-border text-muted')}>{title}</Link>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
