import {Lock} from 'lucide-react';
import type {ReactNode} from 'react';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {EmptyState} from '@/ui/empty-state';
import {Tile} from '@/ui/tile';
import {ScrollPage} from './scroll-page';

/** A page for owners and admins. A member who opens its address is told so instead of meeting errors. */
export function AdminOnly({children}: {children: ReactNode}) {
  if (useIsAdmin()) return children;
  return (
    <ScrollPage>
      <Tile><EmptyState icon={<Lock aria-hidden />} title="This page is for admins" description="Ask an owner or admin of this organization if you need to change something here." /></Tile>
    </ScrollPage>
  );
}
