import type {App} from './apps';

/** An app's mark in a white tile. The name is always written beside it, so the image is decorative. */
export function AppLogo({app}: {app: App}) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-surface" aria-hidden>
      <img src={app.logo} alt="" className="size-6 object-contain" />
    </span>
  );
}
