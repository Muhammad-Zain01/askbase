import {RouterProvider} from 'react-router/dom';
import {ChatProvider} from '@/features/chat/chat-provider';
import {DocumentsProvider} from '@/features/documents/documents-provider';
import {JobsProvider} from '@/features/jobs/jobs-provider';
import {SessionsProvider} from '@/features/sessions/sessions-provider';
import {IngestionProvider} from '@/features/ingestion/ingestion-provider';
import {Toaster} from '@/ui/toaster';
import {TooltipProvider} from '@/ui/tooltip';
import {router} from './router';

export function App() {
  return (
    <TooltipProvider>
      <JobsProvider>
        <IngestionProvider>
          <DocumentsProvider>
            <SessionsProvider>
              <ChatProvider>
                <RouterProvider router={router} />
              </ChatProvider>
            </SessionsProvider>
          </DocumentsProvider>
        </IngestionProvider>
      </JobsProvider>
      <Toaster />
    </TooltipProvider>
  );
}
