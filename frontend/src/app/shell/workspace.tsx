import {Navigate, Outlet, useMatch} from 'react-router';
import {ChatProvider} from '@/features/chat/chat-provider';
import {OrganizationProvider} from '@/features/organizations/organization-provider';
import {useOrganizationSetup} from '@/features/organizations/organization-context';
import {DocumentsProvider} from '@/features/documents/documents-provider';
import {IngestionProvider} from '@/features/ingestion/ingestion-provider';
import {JobsProvider} from '@/features/jobs/jobs-provider';
import {SessionsProvider} from '@/features/sessions/sessions-provider';
import {CREATE_ORGANIZATION_PATH} from '../routes';

export function Workspace() {
  return <OrganizationProvider><OrganizationPages /></OrganizationProvider>;
}

/** Keep active uploads and chat drafts alive when leaving the sidebar for organization setup. */
function OrganizationPages() {
  const {current} = useOrganizationSetup();
  const creating = useMatch(CREATE_ORGANIZATION_PATH);
  if (!current) return creating ? <Outlet /> : <Navigate replace to={CREATE_ORGANIZATION_PATH} />;

  return (
    <JobsProvider>
      <IngestionProvider>
        <DocumentsProvider>
          <SessionsProvider>
            <ChatProvider key={current.id}><Outlet /></ChatProvider>
          </SessionsProvider>
        </DocumentsProvider>
      </IngestionProvider>
    </JobsProvider>
  );
}
