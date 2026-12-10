import {AuthGate} from '@/features/auth/auth-gate';
import {ChatProvider} from '@/features/chat/chat-provider';
import {OrganizationProvider} from '@/features/organizations/organization-provider';
import {DocumentsProvider} from '@/features/documents/documents-provider';
import {IngestionProvider} from '@/features/ingestion/ingestion-provider';
import {JobsProvider} from '@/features/jobs/jobs-provider';
import {SessionsProvider} from '@/features/sessions/sessions-provider';
import {AppShell} from './app-shell';

/** The signed-in app. Each provider loads one kind of data for the open organization. */
export function Workspace() {
  return <AuthGate>
    <OrganizationProvider>
      <JobsProvider>
        <IngestionProvider>
          <DocumentsProvider>
            <SessionsProvider>
              <ChatProvider><AppShell /></ChatProvider>
            </SessionsProvider>
          </DocumentsProvider>
        </IngestionProvider>
      </JobsProvider>
    </OrganizationProvider>
  </AuthGate>;
}
