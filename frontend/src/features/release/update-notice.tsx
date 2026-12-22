import {ArrowUpCircle, X} from 'lucide-react';
import {APP_NAME} from '@/app/app-info';
import {Button} from '@/ui/button';
import {useRelease} from './release-context';

/** A newer release is out: a small card in the sidebar above the account menu, until it is closed or installed. */
export function UpdateNotice({onNavigate}: {onNavigate?: () => void}) {
  const {update, dismissed, dismiss, open} = useRelease();
  if (!update || dismissed) return null;
  return (
    <section aria-label="Update available" className="animate-rise mx-3 mt-2 mb-3 shrink-0 rounded-lg border border-border bg-surface p-3 shadow-xs">
      <div className="flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/8 text-primary">
          <ArrowUpCircle className="size-[18px]" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">Update available</p>
          <p className="text-2xs tabular-nums text-muted">{APP_NAME} v{update.version}</p>
        </div>
        <Button variant="ghost" size="icon-sm" className="-mt-1.5 -mr-1.5" aria-label="Dismiss update" onClick={dismiss}><X aria-hidden /></Button>
      </div>
      <Button variant="soft" size="sm" className="mt-3 w-full" onClick={() => { onNavigate?.(); open(); }}>What’s new</Button>
    </section>
  );
}
