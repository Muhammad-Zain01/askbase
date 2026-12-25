import {ArrowUpCircle, X} from 'lucide-react';
import {APP_NAME} from '@/app/app-info';
import {Button} from '@/ui/button';
import {Tooltip} from '@/ui/tooltip';
import {useRelease} from './release-context';

/** A newer release is out: a small dark card at the bottom of the sidebar, until it is closed or installed. Collapsed, it is one icon that opens What's new. */
export function UpdateNotice({collapsed = false, onNavigate}: {collapsed?: boolean; onNavigate?: () => void}) {
  const {update, dismissed, dismiss, open} = useRelease();
  if (!update || dismissed) return null;
  if (collapsed) {
    const label = `Update available: ${APP_NAME} v${update.version}`;
    return (
      <Tooltip label={label} side="right">
        <Button variant="soft" size="icon" className="mx-auto mb-3.5 shrink-0 rounded-full" aria-label={label} onClick={() => { onNavigate?.(); open(); }}><ArrowUpCircle aria-hidden /></Button>
      </Tooltip>
    );
  }
  return (
    <section aria-label="Update available" className="glow-night animate-rise relative bg-night mx-3.5 mt-2 mb-3.5 shrink-0 rounded-xl p-3.5 text-white">
      <p className="pr-7 text-sm font-semibold">Update available</p>
      <p className="text-2xs tabular-nums text-white/70">{APP_NAME} v{update.version}</p>
      <Button variant="ghost" size="icon-sm" className="absolute top-2 right-2 rounded-full text-white/60 hover:bg-white/10 hover:text-white" aria-label="Dismiss update" onClick={dismiss}><X aria-hidden /></Button>
      <Button size="sm" className="glow-key mt-3 w-full rounded-full" onClick={() => { onNavigate?.(); open(); }}>What’s new</Button>
    </section>
  );
}
