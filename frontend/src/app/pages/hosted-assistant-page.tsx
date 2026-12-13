import {useParams, useSearchParams} from 'react-router';
import {BrandMark} from '../shell/brand';
import {useEmbeddedChatOpen} from '@/features/visitor/use-visitor-presence';
import {VisitorChat} from '@/features/visitor/visitor-chat';
import {getPublicAssistant} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {Skeleton} from '@/ui/skeleton';

/**
 * The page visitors open at /a/<organization>, and the page the widget frames (with ?embed=1, without its own title).
 * It needs no sign-in: the backend answers only while the assistant is published.
 */
export function HostedAssistantPage() {
  const {orgId = ''} = useParams();
  const embedded = useSearchParams()[0].get('embed') === '1';
  const opened = useEmbeddedChatOpen(embedded);
  const assistant = useResource(orgId, (signal) => getPublicAssistant(orgId, signal));

  if (assistant.loading) return <Skeleton className="m-4 h-24" role="status" aria-label="Loading assistant" />;
  if (!assistant.data) {
    return (
      <main className="grid h-full place-items-center p-4 text-center">
        <div>
          <h1 className="text-base font-semibold">This assistant is not available</h1>
          <p className="mt-1 text-sm text-muted">{assistant.error ?? 'Try again later.'}</p>
        </div>
      </main>
    );
  }
  return (
    <main className="mx-auto flex h-full max-w-4xl flex-col bg-surface sm:border-x sm:border-border">
      {embedded ? null : (
        <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-4">
          <BrandMark size={20} />
          <h1 className="truncate text-sm font-medium">{assistant.data.name}</h1>
        </header>
      )}
      <div className="min-h-0 flex-1">
        <VisitorChat key={orgId} orgId={orgId} name={assistant.data.name} showSources={assistant.data.show_sources} opened={opened} />
      </div>
    </main>
  );
}
