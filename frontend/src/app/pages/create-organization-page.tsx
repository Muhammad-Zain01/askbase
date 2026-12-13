import {useLocation, useNavigate} from 'react-router';
import {SetupLayout} from '@/features/auth/auth-layout';
import {useOrganizationSetup} from '@/features/organizations/organization-context';
import {SetupWizard} from '@/features/organizations/setup-wizard';
import {HOME_PATH, returnPath} from '../routes';

export function CreateOrganizationPage() {
  const {current, create} = useOrganizationSetup();
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <SetupLayout>
      <SetupWizard
        onCancel={current ? () => void navigate(returnPath(location.state), {replace: true}) : undefined}
        onComplete={async (setup) => {
          await create(setup);
          void navigate(HOME_PATH, {replace: true});
        }}
      />
    </SetupLayout>
  );
}
