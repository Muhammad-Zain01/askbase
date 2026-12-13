import {useParams, useSearchParams} from 'react-router';
import {CircleSlash, Sparkles} from 'lucide-react';
import {useEmbeddedChatOpen} from '@/features/visitor/use-visitor-presence';
import {VisitorChat} from '@/features/visitor/visitor-chat';
import {getPublicAssistant} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {EmptyState} from '@/ui/empty-state';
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
      <main className="grid h-full place-items-center p-4">
        <EmptyState icon={<CircleSlash aria-hidden />} title="This assistant is not available" description={assistant.error ?? 'Try again later.'} />
      </main>
    );
  }
  return (
    <main className="mx-auto flex h-full max-w-4xl flex-col bg-surface shadow-xs">
      {embedded ? null : (
        <header className="flex items-center gap-2.5 border-b border-border px-5 py-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-primary" aria-hidden>
            <Sparkles className="size-3.5" />
          </span>
          <h1 className="truncate text-lg font-semibold tracking-[-0.01em]">{assistant.data.name}</h1>
        </header>
      )}
      <div className="min-h-0 flex-1">
        <VisitorChat key={orgId} orgId={orgId} name={assistant.data.name} showSources={assistant.data.show_sources} opened={opened} />
      </div>
    </main>
  );
}
