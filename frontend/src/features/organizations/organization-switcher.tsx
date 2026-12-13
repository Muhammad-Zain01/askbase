import {Building2, Plus} from 'lucide-react';
import {createPath, useLocation, useNavigate} from 'react-router';
import {CREATE_ORGANIZATION_PATH} from '@/app/routes';
import {Select} from '@/ui/select';
import {useOrganizations} from './organization-context';

const CREATE_ORGANIZATION = 'create-organization';

export function OrganizationSwitcher({onNavigate}: {onNavigate?: () => void}) {
  const {organizations, current, select} = useOrganizations();
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 grid size-8 -translate-y-1/2 place-items-center rounded-sm bg-primary/10 text-primary">
        <Building2 className="size-4.5" />
      </span>
      <Select className="h-14 border-border pl-14 font-semibold" aria-label="Organization" value={current.id} onValueChange={(id) => {
        if (id === CREATE_ORGANIZATION) void navigate(CREATE_ORGANIZATION_PATH, {state: {from: createPath(location)}});
        else select(id);
        onNavigate?.();
      }} options={[
        ...organizations.map((organization) => ({value: organization.id, label: organization.name})),
        {value: CREATE_ORGANIZATION, label: 'Create organization', group: 'Manage', icon: <Plus className="size-4" aria-hidden />},
      ]} />
    </div>
  );
}
