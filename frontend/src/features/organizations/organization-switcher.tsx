import {Plus} from 'lucide-react';
import {useNavigate} from 'react-router';
import {Select} from '@/ui/select';
import {useOrganizations} from './organization-context';

const CREATE_ORGANIZATION = 'create-organization';

export function OrganizationSwitcher({onNavigate}: {onNavigate?: () => void}) {
  const {organizations, current, select} = useOrganizations();
  const navigate = useNavigate();

  return (
    <div className="space-y-1.5 px-1">
      <p className="px-2 text-2xs font-semibold uppercase tracking-wider text-muted/80">Organization</p>
      <Select aria-label="Organization" value={current.id} onValueChange={(id) => {
        if (id === CREATE_ORGANIZATION) void navigate('/organizations/new');
        else select(id);
        onNavigate?.();
      }} options={[
        ...organizations.map((organization) => ({value: organization.id, label: organization.name})),
        {value: CREATE_ORGANIZATION, label: 'Create organization', group: 'Manage', icon: <Plus className="size-4" aria-hidden />},
      ]} />
    </div>
  );
}
