import {useState, type ReactNode} from 'react';
import {useIsAdmin, useOrgId} from '@/features/organizations/organization-context';
import {getRelease} from '@/lib/api/release';
import {useResource} from '@/lib/use-resource';
import {ReleaseContext} from './release-context';
import {ReleaseDrawer} from './release-drawer';

const DISMISSED_KEY = 'askbase.dismissed-release';
/** The server asks GitHub once a day. A tab left open catches up a few hours later. */
const POLL_MS = 6 * 60 * 60 * 1000;

/** Tells owners and admins about a newer AskBase release. Members make no request. A failed one shows nothing. */
export function ReleaseProvider({children}: {children: ReactNode}) {
  const orgId = useOrgId();
  const isAdmin = useIsAdmin();
  const {data} = useResource(isAdmin ? `release:${orgId}` : null, (signal) => getRelease(orgId, signal), () => POLL_MS);
  const [closed, setClosed] = useState(() => window.localStorage.getItem(DISMISSED_KEY));
  const [open, setOpen] = useState(false);
  const update = data?.update;

  function dismiss() {
    if (!update) return;
    window.localStorage.setItem(DISMISSED_KEY, update.version);
    setClosed(update.version);
  }

  return (
    <ReleaseContext value={{current: data?.current, update, dismissed: !!update && closed === update.version, dismiss, open: () => setOpen(true)}}>
      {children}
      {data && update && <ReleaseDrawer current={data.current} update={update} open={open} onOpenChange={setOpen} />}
    </ReleaseContext>
  );
}
