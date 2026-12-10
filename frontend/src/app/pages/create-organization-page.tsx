import {useNavigate} from 'react-router';
import {useOrganizations} from '@/features/organizations/organization-context';
import {SetupWizard} from '@/features/organizations/setup-wizard';
import {HOME_PATH} from '../routes';
import {ScrollPage} from '../shell/scroll-page';

export function CreateOrganizationPage() {
  const {create} = useOrganizations();
  const navigate = useNavigate();
  return (
    <ScrollPage>
      <div className="mx-auto max-w-xl">
        <SetupWizard onCancel={() => void navigate(HOME_PATH)} onComplete={async (setup) => {
          await create(setup);
          void navigate(HOME_PATH, {replace: true});
        }} />
      </div>
    </ScrollPage>
  );
}
