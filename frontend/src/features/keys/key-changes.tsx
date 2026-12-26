import {History} from 'lucide-react';
import {useOrgId} from '@/features/organizations/organization-context';
import {listKeyChanges, type KeyChange, type KeyEntry} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {EmptyState} from '@/ui/empty-state';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';

/** The server returns this many of the newest changes. */
const MOST = 200;
const TOOL_LABELS: Record<string, string> = {
  add_website: 'Added a website', add_document: 'Added a document', remove_source: 'Removed a source',
  update_instructions: 'Changed the instructions', suggest_test_question: 'Suggested a test question', run_evaluation: 'Started an evaluation',
  publish_draft: 'Published a version', update_channel: 'Changed a channel',
};

/** What an agent changed with one key, newest first. */
export function KeyChanges({apiKey, onClose}: {apiKey: KeyEntry; onClose: () => void}) {
  const orgId = useOrgId();
  const changes = useResource(`key-changes-${apiKey.id}`, (signal) => listKeyChanges(orgId, apiKey.id, signal));
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent title="Changes" description={`What ${apiKey.name} changed in this organization.`}>
        <ChangeList changes={changes.data} error={changes.error} onRetry={changes.reload} />
      </SheetContent>
    </Sheet>
  );
}

export function ChangeList({changes, error, onRetry}: {changes?: KeyChange[]; error?: string; onRetry: () => void}) {
  if (!changes) {
    return error
      ? <Alert tone="danger" title="Could not load the changes" action={<Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}>{error}</Alert>
      : <Skeleton role="status" aria-label="Loading changes" className="h-40 rounded-xl" />;
  }
  if (changes.length === 0) return <EmptyState icon={<History aria-hidden />} title="No changes" description="Reading is not listed here." />;
  return (
    <>
      <ul aria-label="Changes" className="divide-y divide-border">
        {changes.map((change) => (
          <li key={change.id} className="flex items-start justify-between gap-3 py-3 first:pt-0">
            <div className="min-w-0">
              <p className="text-sm font-medium">{TOOL_LABELS[change.tool] ?? change.tool}</p>
              <p className="text-sm text-muted [overflow-wrap:anywhere]">{change.target}</p>
              <time dateTime={change.createdAt} className="text-xs text-muted">{formatDateTime(change.createdAt)}</time>
            </div>
            <Outcome status={change.status} />
          </li>
        ))}
      </ul>
      {changes.length >= MOST && <p className="pt-3 text-xs text-muted">Only the newest {MOST} are shown.</p>}
    </>
  );
}

function Outcome({status}: {status: KeyChange['status']}) {
  if (status === 'done') return <Badge tone="success" dot>Done</Badge>;
  if (status === 'failed') return <Badge tone="danger" dot>Failed</Badge>;
  return <Badge tone="warning" dot>Not finished</Badge>;
}
