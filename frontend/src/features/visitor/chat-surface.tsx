import {ArrowUpRight} from 'lucide-react';
import type {ReactNode} from 'react';
import {BrandMark} from '@/app/shell/brand';
import {chatTheme} from './chat-theme';
import type {ChatAppearance} from '@/lib/api/appearance';
import {cn} from '@/lib/cn';

// Keep these paths aligned with the standalone, dependency-free launcher.
const paths = {
  chat: 'M21 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 3V11.5A7.5 7.5 0 0 1 10.5 4h3a7.5 7.5 0 0 1 7.5 7.5Z',
  support: 'M3 14v-2a9 9 0 0 1 18 0v6q0 3-3 3h-5M3 12h4v6H5q-2 0-2-2Z M21 12h-4v6h4',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3m0 3h.01',
};

export function ChatIcon({icon, size = 18}: {icon: ChatAppearance['icon']; size?: number}) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[icon]} />
    </svg>
  );
}

/** Shared by the live page, embedded frame and offline preview. Keep theme overrides inside the chat. */
export function ChatSurface({name, embedded, appearance, preview, children}: {
  name: string; embedded: boolean; appearance?: ChatAppearance; preview?: boolean; children: ReactNode;
}) {
  const header = appearance?.header ?? (embedded ? 'hidden' : 'plain');
  const solid = header === 'solid';
  return (
    <div className={cn('mx-auto flex h-full max-w-4xl flex-col bg-surface', !embedded && 'sm:border-x sm:border-border')} style={appearance && chatTheme(appearance.color)}>
      {header !== 'hidden' && (
        <header className={cn('flex max-h-[35%] shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 overflow-y-auto px-4 py-3',
          solid ? 'bg-primary text-primary-text' : 'border-b border-border')}>
          <div className="flex min-w-0 items-center gap-2.5">
            {appearance ? (
              <span className={cn('grid size-8 shrink-0 place-items-center rounded-md', solid ? 'bg-primary-text/15' : 'bg-primary/8 text-primary')}>
                <ChatIcon icon={appearance.icon} />
              </span>
            ) : <BrandMark size={20} />}
            <h1 className="text-sm font-semibold wrap-anywhere">{name}</h1>
          </div>
          {!!appearance?.links.length && (
            <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
              {appearance.links.map(({label, url}, index) => (
                <a key={index} href={preview ? undefined : url} target="_blank" rel="noopener noreferrer"
                  className={cn('flex min-w-0 items-center gap-1 rounded-sm py-1 text-xs font-medium wrap-anywhere hover:underline focus-visible:outline-2', !solid && 'text-primary')}>
                  {label}<ArrowUpRight aria-hidden className="size-3.5 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </header>
      )}
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
