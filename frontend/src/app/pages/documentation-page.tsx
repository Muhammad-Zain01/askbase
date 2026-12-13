import {ArrowUpRight, Hash, Menu, Search} from 'lucide-react';
import {useEffect, useRef, useState, type RefObject} from 'react';
import {Link, useLocation, useParams} from 'react-router';
import {findTopics, pages} from '@/features/documentation/catalog';
import {groups, guidePath, type Guide} from '@/features/documentation/guide';
import {cn} from '@/lib/cn';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Input} from '@/ui/input';
import {Kbd} from '@/ui/kbd';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {DOCS_PATH, HOME_PATH} from '../routes';
import {BrandLockup} from '../shell/brand';

const SEARCH_ID = 'docs-search';

// Prose styling for article bodies: inline code as chips, links in the action colour, numbered steps.
const PROSE = cn(
  'space-y-4 text-base leading-7 wrap-anywhere text-fg/85',
  '[&_:not(pre)>code]:rounded-sm [&_:not(pre)>code]:border [&_:not(pre)>code]:border-border [&_:not(pre)>code]:bg-surface-alt [&_:not(pre)>code]:px-1 [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-xs [&_:not(pre)>code]:text-fg',
  '[&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5 [&_li]:pl-1 [&_li::marker]:text-muted',
  '[&_p_a]:text-fg [&_li_a]:text-fg [&_td_a]:text-fg [&_p_a]:underline [&_li_a]:underline [&_td_a]:underline [&_p_a]:decoration-fg/30 [&_li_a]:decoration-fg/30 [&_td_a]:decoration-fg/30 [&_p_a]:underline-offset-2 [&_li_a]:underline-offset-2 [&_td_a]:underline-offset-2',
  '[&_p_a:hover]:decoration-fg [&_li_a:hover]:decoration-fg [&_td_a:hover]:decoration-fg [&_strong]:font-semibold [&_strong]:text-fg',
);

/** Moves keyboard focus to the topic search when "/" is pressed outside a text field. */
function useSearchShortcut() {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const field = document.getElementById(SEARCH_ID);
      if (!field) return;
      event.preventDefault();
      field.focus();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** The section currently under the top of the scroll area, for the "On this page" list. */
function useActiveSection(page: Guide | undefined, root: RefObject<HTMLElement | null>) {
  const [spy, setSpy] = useState<{slug: string; id: string}>();
  useEffect(() => {
    if (!page || typeof IntersectionObserver === 'undefined') return;
    const ids = page.sections.map(section => section.id);
    const visible = new Set<string>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target.id);
        else visible.delete(entry.target.id);
      }
      const first = ids.find(id => visible.has(id));
      if (first) setSpy({slug: page.slug, id: first});
    }, {root: root.current, rootMargin: '0px 0px -65% 0px'});
    for (const id of ids) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [page, root]);
  return page && spy?.slug === page.slug ? spy.id : page?.sections[0]?.id;
}

function SearchField({query, onQuery, id, className}: {query: string; onQuery: (value: string) => void; id?: string; className?: string}) {
  return (
    <Input id={id} type="search" aria-label="Search topics" placeholder="Search topics" className={className}
      leading={<Search aria-hidden />} trailing={id ? <Kbd aria-hidden>/</Kbd> : undefined}
      value={query} onChange={event => onQuery(event.target.value)} />
  );
}

function Topics({current, query, onNavigate}: {current?: Guide; query: string; onNavigate?: () => void}) {
  const results = findTopics(query);
  return (
    <nav aria-label="Documentation" className="space-y-4">
      {results.length === 0 && <p role="status" className="px-2 text-sm text-muted">No matching topics.</p>}
      {groups.map(group => {
        const topics = results.filter(page => page.group === group);
        return topics.length > 0 && (
          <div key={group}>
            <h2 className="mb-1 px-2 font-sans text-2xs text-muted">{group}</h2>
            <ul className="space-y-0.5">
              {topics.map(page => (
                <li key={page.slug}>
                  <Link to={guidePath(page.slug)} onClick={onNavigate} aria-current={page === current ? 'page' : undefined}
                    className={cn('focus-ring flex h-7 items-center rounded-md px-2 text-sm transition-colors',
                      page === current ? 'bevel-neutral font-medium text-fg' : 'border border-transparent text-fg/70 hover:bg-fg/5 hover:text-fg')}>
                    <span className="truncate">{page.label}</span>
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

function DocsHeader({current, query, onQuery}: {current?: Guide; query: string; onQuery: (value: string) => void}) {
  const [open, setOpen] = useState(false);
  return (
    <header className="h-12 shrink-0 border-b border-border">
      <div className="mx-auto flex h-full max-w-[1400px] items-center gap-3 px-3 sm:px-5">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button aria-label="Open documentation menu" size="icon-sm" variant="ghost" className="md:hidden"><Menu aria-hidden /></Button>
          </SheetTrigger>
          <SheetContent title="Documentation" className="right-auto left-0 w-[min(18rem,90%)] border-r border-l-0" bodyClassName="space-y-4">
            <SearchField query={query} onQuery={onQuery} />
            <Topics current={current} query={query} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <Link to={DOCS_PATH} className="focus-ring flex items-center gap-3 rounded-md">
          <BrandLockup />
          <span aria-hidden className="h-4 w-px bg-border" />
          <span className="text-sm font-medium text-muted">Docs</span>
        </Link>
        <div className="mx-auto hidden w-full max-w-72 sm:block md:ml-6 md:mr-auto">
          <SearchField id={SEARCH_ID} query={query} onQuery={onQuery} />
        </div>
        <Link to={HOME_PATH} className={cn(buttonVariants({variant: 'outline', size: 'sm'}), 'ml-auto sm:ml-0')}>
          Open AskBase<ArrowUpRight aria-hidden />
        </Link>
      </div>
    </header>
  );
}

function PageLink({page, direction}: {page: Guide; direction: 'previous' | 'next'}) {
  return (
    <Link to={guidePath(page.slug)} rel={direction === 'previous' ? 'prev' : 'next'}
      className={cn('pressable focus-ring block rounded-lg border border-border px-3 py-2 hover:border-(--edge-strong) hover:bg-surface-alt',
        direction === 'next' && 'col-start-2 text-right')}>
      <span className="block text-2xs text-muted">{direction === 'previous' ? 'Previous' : 'Next'}</span>
      <span className="block truncate text-sm font-medium">{page.label}</span>
    </Link>
  );
}

function Article({page}: {page: Guide}) {
  const index = pages.indexOf(page);
  const previous = pages[index - 1];
  const next = pages[index + 1];
  return (
    <article className={cn('mx-auto w-full min-w-0', page.wide ? 'max-w-[1040px]' : 'max-w-[720px]')}>
      <p className="mb-1 text-xs text-muted">{page.group}</p>
      <h1 className="text-2xl font-semibold tracking-tight">{page.title}</h1>
      <p className="mt-2 max-w-[720px] text-base text-muted">{page.summary}</p>
      {page.sections.map(section => (
        <section key={section.id} id={section.id} className="mt-8 scroll-mt-4 border-t border-border pt-6">
          <h2 className="group mb-3 flex items-center gap-2 text-lg font-semibold tracking-tight">
            {section.title}
            <Link to={`#${section.id}`} aria-label={`Link to ${section.title}`}
              className="focus-ring rounded-sm text-muted opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
              <Hash className="size-3.5" aria-hidden />
            </Link>
          </h2>
          <div className={PROSE}>{section.body}</div>
        </section>
      ))}
      <nav aria-label="More topics" className="mt-12 grid grid-cols-2 gap-3 border-t border-border pt-6">
        {previous && <PageLink page={previous} direction="previous" />}
        {next && <PageLink page={next} direction="next" />}
      </nav>
    </article>
  );
}

function OnThisPage({page, active}: {page: Guide; active?: string}) {
  return (
    <nav aria-label="On this page" className={cn('hidden w-48 shrink-0 overflow-y-auto py-8 pr-4', page.wide ? '2xl:block' : 'xl:block')}>
      <h2 className="mb-2 font-sans text-2xs text-muted">On this page</h2>
      <ul className="border-l border-border">
        {page.sections.map(({id, title}) => (
          <li key={id}>
            <Link to={`#${id}`} aria-current={id === active ? 'location' : undefined}
              className={cn('focus-ring -ml-px block border-l py-1 pl-3 text-xs transition-colors',
                id === active ? 'border-l-2 border-fg font-medium text-fg' : 'border-transparent text-muted hover:text-fg')}>{title}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Public route. Keep this tree independent of AuthGate and the workspace providers.
export function Component() {
  const slug = (useParams()['*'] ?? '').replace(/\/+$/, '');
  const page = pages.find(item => item.slug === slug);
  const {hash, key} = useLocation();
  const main = useRef<HTMLElement>(null);
  const [query, setQuery] = useState('');
  const active = useActiveSection(page, main);
  useSearchShortcut();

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
      <DocsHeader current={page} query={query} onQuery={setQuery} />
      <div className="mx-auto flex min-h-0 w-full max-w-[1400px] flex-1">
        <aside className="hidden w-60 shrink-0 overflow-y-auto border-r border-border px-3 py-5 md:block">
          <Topics current={page} query={query} />
        </aside>
        <main ref={main} className="min-w-0 flex-1 overflow-y-auto px-5 py-8 sm:px-8 lg:px-12">
          {page ? <Article page={page} /> : (
            <div className="mx-auto max-w-[720px] space-y-3">
              <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
              <Link to={DOCS_PATH} className="text-fg underline decoration-fg/30 underline-offset-2 hover:decoration-fg">Back to documentation</Link>
            </div>
          )}
        </main>
        {page && <OnThisPage page={page} active={active} />}
      </div>
    </div>
  );
}
