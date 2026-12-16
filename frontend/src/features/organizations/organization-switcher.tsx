import {Check, ChevronsUpDown, Plus} from 'lucide-react';
import {createPath, useLocation, useMatch, useNavigate} from 'react-router';
import {CREATE_ORGANIZATION_PATH} from '@/app/routes';
import {cn} from '@/lib/cn';
import {Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {useOrganizations} from './organization-context';

/** The organization's initial on a small coloured tile. */
function OrganizationTile({name, className}: {name: string; className?: string}) {
  return (
    <span aria-hidden className={cn('bevel grid size-5 shrink-0 place-items-center rounded-sm bg-primary text-[10px] font-semibold text-primary-text uppercase', className)}>
      {Array.from(name.trim())[0] ?? '?'}
    </span>
  );
}

export function OrganizationSwitcher({onNavigate}: {onNavigate?: () => void}) {
  const {organizations, current, select} = useOrganizations();
  const navigate = useNavigate();
  const location = useLocation();
  const source = useMatch('/knowledge/sources/:sourceId');

  return (
    <Menu>
      <MenuTrigger aria-label={`Organization: ${current.name}`}
        className="bevel-neutral pressable focus-ring flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-sm font-semibold">
        <OrganizationTile name={current.name} />
        <span className="min-w-0 flex-1 truncate">{current.name}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted" aria-hidden />
      </MenuTrigger>
      <MenuContent className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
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
            <OrganizationTile name={organization.name} className="size-4 text-[9px]" />
            <span className="min-w-0 flex-1 truncate">{organization.name}</span>
            {organization.id === current.id ? <Check className="text-fg!" aria-label="Current" /> : null}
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
