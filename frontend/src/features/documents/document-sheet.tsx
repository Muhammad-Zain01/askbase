import {Link} from 'react-router';
import type {DocumentRecord} from '@/lib/api';
import {formatBytes, formatDateTime, pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {DescriptionList} from '@/ui/description-list';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {AttemptList} from './attempt-list';
import {DOCUMENT_STATUS} from './document-status';
import {useAttempts} from './use-attempts';

function Mono({value}: {value: string}) {
  return (
    <span className="block truncate font-mono text-xs" title={value}>
      {value}
    </span>
  );
}

function Attempts({document}: {document: DocumentRecord}) {
  const {state, retry} = useAttempts(document.id, document.updatedAt);
  if (state.status === 'loading') {
    return (
      <div className="space-y-2" role="status" aria-label="Loading attempts">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <Alert
        tone="danger"
        action={
          <Button variant="ghost" size="xs" onClick={retry}>
            Try again
          </Button>
        }
      >
        {state.message}
      </Alert>
    );
  }
  if (!state.attempts.length) return <p className="text-xs text-muted">No attempts recorded.</p>;
  return <AttemptList attempts={state.attempts} />;
}

/** Everything the backend knows about one document, and the history of indexing it. */
export function DocumentSheet({document, onClose}: {document: DocumentRecord | null; onClose: () => void}) {
  return (
    <Sheet open={document !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {document ? (
        <SheetContent
          title={document.filename}
          description={`${formatBytes(document.sizeBytes)} · added ${formatDateTime(document.createdAt)}`}
          footer={
            <>
              <Button variant="outline" onClick={onClose}>Close</Button>
              <Link className={buttonVariants()} to={`/evaluations/questions?document=${document.id}`} onClick={onClose}>
                Evaluate this document
              </Link>
            </>
          }
        >
          <div className="space-y-5">
            {document.status === 'failed' && document.lastError ? (
              <Alert tone="danger" title="Document error">
                {document.lastError}
              </Alert>
            ) : null}

            <section aria-label="Details">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold tabular-nums">
                  <span className="text-3xl tracking-tight">{document.chunkCount.toLocaleString('en-US')}</span>{' '}
                  <span className="text-base font-medium text-muted">{document.chunkCount === 1 ? 'passage' : 'passages'}</span>
                </p>
                <Badge tone={DOCUMENT_STATUS[document.status].tone} dot>{DOCUMENT_STATUS[document.status].label}</Badge>
              </div>
              <DescriptionList
                className="mt-3"
                items={[
                  {label: 'Last updated', value: formatDateTime(document.updatedAt)},
                  {label: 'Document ID', value: <Mono value={document.id} />},
                  {label: 'Content hash', value: <Mono value={document.contentHash} />},
                ]}
              />
            </section>

            <section>
              <h3 className="mb-1 text-base font-semibold tracking-tight">{pluralize(document.attemptCount, 'attempt')}</h3>
              <Attempts document={document} />
            </section>
          </div>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
