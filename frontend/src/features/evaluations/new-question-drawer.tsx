import {useState} from 'react';
import type {CaseInput, Passage} from '@/lib/api/evaluations';
import type {DocumentRecord} from '@/lib/api/documents';
import {Alert} from '@/ui/alert';
import {Field} from '@/ui/input';
import {Select} from '@/ui/select';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {CaseEditor} from './case-editor';
import {usePassages} from './use-evaluation-data';

const BLANK: CaseInput = {question: '', reference_answer: '', evidence: [], kind: 'answer', review_status: 'pending'};

function NewQuestionBody({documents, defaultDocumentId, onSave, onClose}: {documents: DocumentRecord[]; defaultDocumentId: string; onSave: (documentId: string, body: CaseInput) => Promise<void>; onClose: () => void}) {
  const [documentId, setDocumentId] = useState(documents.some((d) => d.id === defaultDocumentId) ? defaultDocumentId : (documents[0]?.id ?? ''));
  const passages = usePassages(documentId);
  const texts: Passage[] = passages.data ?? [];

  return (
    <SheetContent title="Add a question" description="Write a question yourself. It joins the questions of the document you choose." className="w-[min(36rem,100%)]">
      <div className="space-y-4">
        <Field label="Document" hint="The question is checked against, and tested on, this document.">
          {(props) => <Select {...props} value={documentId} onValueChange={setDocumentId} placeholder="Choose a document" options={documents.map((d) => ({value: d.id, label: d.filename}))} />}
        </Field>
        {passages.error ? <Alert tone="danger">Could not read this document’s text: {passages.error}</Alert> : null}
        {passages.loading ? <Skeleton className="h-40" /> : null}
        {documentId && !passages.loading && !passages.error ? (
          <div className="border-t border-border pt-4">
            <CaseEditor key={documentId} title="New question" initial={BLANK} passages={texts} onCancel={onClose} onSave={(body) => onSave(documentId, body)} />
          </div>
        ) : null}
        {!documents.length ? <Alert tone="info">Upload and ingest a document on the Ingestion page first.</Alert> : null}
      </div>
    </SheetContent>
  );
}

/** Write a question by hand: pick the document, then fill in the question, the expected answer and the quotes. */
export function NewQuestionDrawer({open, ...rest}: {open: boolean; documents: DocumentRecord[]; defaultDocumentId: string; onSave: (documentId: string, body: CaseInput) => Promise<void>; onClose: () => void}) {
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : rest.onClose())}>
      {open ? <NewQuestionBody {...rest} /> : null}
    </Sheet>
  );
}
