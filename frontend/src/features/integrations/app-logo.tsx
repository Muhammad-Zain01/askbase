import {cn} from '@/lib/cn';
import type {App} from './apps';

/** An app's mark in a round tile. The name is always written beside it, so the image is decorative. */
export function AppLogo({app, large = false}: {app: App; /** Beside the title of the app's own page. */ large?: boolean}) {
  return (
    <span className={cn('grid shrink-0 place-items-center rounded-full', large ? 'size-12 bg-surface' : 'size-9 bg-background')} aria-hidden>
      <img src={app.logo} alt="" className={cn('object-contain', large ? 'size-6' : 'size-5')} />
    </span>
  );
}
