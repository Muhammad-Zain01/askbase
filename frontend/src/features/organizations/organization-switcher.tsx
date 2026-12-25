import {Check, ChevronsUpDown, Plus} from 'lucide-react';
import {createPath, useLocation, useMatch, useNavigate} from 'react-router';
import {CREATE_ORGANIZATION_PATH} from '@/app/routes';
import {cn} from '@/lib/cn';
import {Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {useOrganizations} from './organization-context';

/** The organization's initial on a small round tile. */
function OrganizationTile({name, className}: {name: string; className?: string}) {
  return (
    <span aria-hidden className={cn('grid size-6.5 shrink-0 place-items-center rounded-full bg-primary text-2xs font-semibold text-primary-text uppercase', className)}>
      {Array.from(name.trim())[0] ?? '?'}
    </span>
  );
}

export function OrganizationSwitcher({collapsed = false, onNavigate}: {collapsed?: boolean; onNavigate?: () => void}) {
  const {organizations, current, select} = useOrganizations();
  const navigate = useNavigate();
  const location = useLocation();
  const source = useMatch('/knowledge/sources/:sourceId');

  return (
    <Menu>
      <MenuTrigger aria-label={`Organization: ${current.name}`}
        className={cn('pressable focus-ring flex h-10 w-full items-center gap-2.5 rounded-full bg-surface text-left text-sm font-medium hover:bg-primary/5 data-[state=open]:bg-primary/8', collapsed ? 'justify-center' : 'pr-2.5 pl-2')}>
        <OrganizationTile name={current.name} />
        {collapsed ? null : <>
          <span className="min-w-0 flex-1 truncate">{current.name}</span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted" aria-hidden />
        </>}
      </MenuTrigger>
      <MenuContent side={collapsed ? 'right' : 'bottom'} className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
        <MenuLabel>Organizations</MenuLabel>
        {organizations.map((organization) => (
          <MenuItem key={organization.id} onSelect={() => {
            // Drop the previous tenant's source ID before mounting the new workspace.
            if (source && current.id !== organization.id) {
              void navigate('/knowledge', {replace: true, flushSync: true});
            }
            select(organization.id);
            onNavigate?.();
          }}>
            <OrganizationTile name={organization.name} className="size-5" />
            <span className="min-w-0 flex-1 truncate">{organization.name}</span>
            {organization.id === current.id ? <Check className="text-primary!" aria-label="Current" /> : null}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem onSelect={() => {
          void navigate(CREATE_ORGANIZATION_PATH, {state: {from: createPath(location)}});
          onNavigate?.();
        }}>
          <Plus aria-hidden />Create organization
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
