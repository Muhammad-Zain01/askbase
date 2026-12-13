import {useOutletContext} from 'react-router';
import {SetupLayout} from '@/features/auth/auth-layout';
import {SetupWizard} from '@/features/organizations/setup-wizard';
import {register} from '@/lib/api';

export function SetupPage() {
  const reload = useOutletContext<() => void>();
  return (
    <SetupLayout>
      <SetupWizard firstRun onComplete={async (organization, owner) => {
        await register({...owner, organization});
        reload();
      }} />
    </SetupLayout>
  );
}
