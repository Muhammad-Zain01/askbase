import {useState} from 'react';
import {Check, Pencil, RotateCcw, Trash2, X} from 'lucide-react';
import {errorMessage} from '@/lib/api/http';
import type {CaseInput, EvalQuestion, Passage} from '@/lib/api/evaluations';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {approvalProblems, CASE_KIND_LABEL} from './case-review';
import {CaseEditor} from './case-editor';
import {DeleteEvaluationDialog} from './delete-evaluation-dialog';
import {EvidenceList} from './evidence-list';
import {PassageViewSheet} from './passage-sheets';
import {REVIEW_STATUS} from './status';
import {useDatasetDetail} from './use-evaluation-data';

const heading = 'mb-1.5 text-xs font-medium text-muted';
const WIDE = 'w-[min(36rem,100%)]';

const bodyOf = (item: EvalQuestion, review_status: CaseInput['review_status']): CaseInput => ({
  question: item.question,
  reference_answer: item.reference_answer,
  evidence: item.evidence,
  kind: item.kind,
  review_status,
});

function DrawerBody({item, onSave, onDelete}: {item: EvalQuestion; onSave: (item: EvalQuestion, body: CaseInput) => Promise<void>; onDelete: (item: EvalQuestion) => Promise<void>}) {
  const detail = useDatasetDetail(item.dataset_id);
  const passages: Passage[] = detail.data?.source.passages ?? [];
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewing, setViewing] = useState<{passage: Passage; quote: string} | null>(null);
  const {label, tone} = REVIEW_STATUS[item.review_status];
  const problems = approvalProblems(item, passages);
  const documentName = item.document_name ?? 'Deleted document';

  const setStatus = async (status: CaseInput['review_status']) => {
    setBusy(true);
    setError('');
    try {
      await onSave(item, bodyOf(item, status));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const footer = editing ? undefined : (
    <>
      <Button variant="ghost" size="icon-sm" className="mr-auto text-danger" aria-label="Delete question" title="Delete question" disabled={busy} onClick={() => setConfirmDelete(true)}>
        <Trash2 aria-hidden />
      </Button>
      <Button variant="ghost" onClick={() => setEditing(true)}>
        <Pencil aria-hidden />
        Edit
      </Button>
      {item.review_status === 'rejected' ? (
        <Button variant="outline" loading={busy} onClick={() => void setStatus('pending')}>
          <RotateCcw aria-hidden />
          Restore
        </Button>
      ) : item.review_status === 'pending' ? (
        <Button variant="outline" loading={busy} onClick={() => void setStatus('rejected')}>
          <X aria-hidden />
          Reject
        </Button>
      ) : null}
      {item.review_status === 'approved' ? (
        <Button variant="outline" loading={busy} onClick={() => void setStatus('pending')}>
          <RotateCcw aria-hidden />
          Remove approval
        </Button>
      ) : (
        <Button loading={busy} disabled={problems.length > 0 || detail.loading} onClick={() => void setStatus('approved')}>
          <Check aria-hidden />
          Approve
        </Button>
      )}
    </>
  );

  return (
    <SheetContent title="Question" description={documentName} footer={footer} className={WIDE}>
      {editing ? (
        <CaseEditor
          title="Edit question"
          initial={bodyOf(item, item.review_status)}
          passages={passages}
          onCancel={() => setEditing(false)}
          onSave={async (next) => {
            await onSave(item, next);
            setEditing(false);
          }}
        />
      ) : (
        <div className="divide-y divide-border [&>section]:py-4 [&>section:first-child]:pt-0">
          <section>
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <Badge tone={tone} dot>
                {label}
              </Badge>
              <Badge tone="outline">{CASE_KIND_LABEL[item.kind]}</Badge>
            </div>
            <h3 className={heading}>Question</h3>
            <p className="text-base font-semibold leading-snug">{item.question}</p>
          </section>
          <section>
            <h3 className={heading}>{item.kind === 'answer' ? 'Expected answer' : 'Expected behavior'}</h3>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{item.reference_answer}</p>
          </section>
          {item.kind === 'answer' ? (
            <section>
              <h3 className={heading}>Supporting quotes</h3>
              {detail.loading ? <Skeleton className="h-20" /> : null}
              {!detail.loading && item.evidence.length ? <EvidenceList evidence={item.evidence} passages={passages} onView={(passage, quote) => setViewing({passage, quote})} /> : null}
              {!detail.loading && !item.evidence.length ? <p className="text-sm text-muted">No supporting quotes yet.</p> : null}
              {detail.error ? <p className="mt-2 text-xs text-danger">Could not load the document text to check the quotes: {detail.error}</p> : null}
            </section>
          ) : null}
          {(item.review_status !== 'approved' && problems.length && !detail.loading) || error ? (
            <section className="space-y-2">
              {item.review_status !== 'approved' && problems.length && !detail.loading ? (
                <Alert tone="info" title="Can’t approve yet">
                  {problems.join(' ')} Use Edit to fix it.
                </Alert>
              ) : null}
              {error ? <Alert tone="danger">{error}</Alert> : null}
            </section>
          ) : null}
        </div>
      )}
      <PassageViewSheet view={viewing} onClose={() => setViewing(null)} />
      {confirmDelete ? (
        <DeleteEvaluationDialog kind="question" label={item.question} onDelete={() => onDelete(item)} onClose={() => setConfirmDelete(false)} />
      ) : null}
    </SheetContent>
  );
}

/** A question opens here: what it asks, what it expects and the quotes behind it, with approve / reject / edit. */
export function QuestionDrawer({item, onSave, onDelete, onClose}: {
  item: EvalQuestion | null;
  onSave: (item: EvalQuestion, body: CaseInput) => Promise<void>;
  onDelete: (item: EvalQuestion) => Promise<void>;
  onClose: () => void;
}) {
  return (
    <Sheet open={item !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {item ? <DrawerBody key={item.id} item={item} onSave={onSave} onDelete={onDelete} /> : null}
    </Sheet>
  );
}
