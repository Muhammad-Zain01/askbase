import type {ReactNode} from 'react';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {ScrollPage} from './scroll-page';

/** A page for owners and admins. A member who opens its address is told so instead of meeting errors. */
export function AdminOnly({children}: {children: ReactNode}) {
  if (useIsAdmin()) return children;
  return (
    <ScrollPage>
      <Alert tone="info" title="This page is for admins">Ask an owner or admin of this organization if you need to change something here.</Alert>
    </ScrollPage>
  );
}
