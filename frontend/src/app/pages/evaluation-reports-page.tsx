import {useState} from 'react';
import {Link, useNavigate, useParams, useSearchParams} from 'react-router';
import {BarChart3} from 'lucide-react';
import {useDocuments} from '@/features/documents/documents-context';
import {DeleteEvaluationDialog} from '@/features/evaluations/delete-evaluation-dialog';
import {GuideSheet} from '@/features/evaluations/guide-sheet';
import {useJobs} from '@/features/jobs/jobs-context';
import {ReportsTable} from '@/features/evaluations/reports-table';
import {useRuns} from '@/features/evaluations/use-evaluation-data';
import {withParams} from '@/features/evaluations/url-state';
import {deleteReport, type EvalRun} from '@/lib/api/evaluations';
import {formatDateTime, pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {EvaluationReportPage} from './evaluation-report-page';
import {useOrgId} from '@/features/organizations/organization-context';

const ALL = 'all';

function ReportsList() {
  const orgId = useOrgId();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const documentId = params.get('document') ?? '';
  const {documents} = useDocuments();
  const jobs = useJobs();
  const runs = useRuns(documentId);
  const [deleting, setDeleting] = useState<EvalRun | null>(null);
  const list = runs.data ?? [];
  const names = new Map((documents ?? []).map((d) => [d.id, d.filename]));

  return (
    <ScrollPage>
      <PageHeader
        title="Reports"
        description="Review scores and individual answers from past evaluation runs."
        actions={<GuideSheet />}
      />
      {runs.error ? (
        <Alert
          tone="danger"
          title="Could not load reports"
          action={
            <Button size="sm" variant="outline" onClick={runs.reload}>
              Try again
            </Button>
          }
        >
          {runs.error}
        </Alert>
      ) : null}
      {runs.loading || list.length ? (
        <Card>
          <CardHeader>
            <Select
              className="w-full sm:w-64"
              aria-label="Document"
              value={documentId || ALL}
              onValueChange={(id) => setParams(withParams(params, {document: id === ALL ? undefined : id}), {replace: true})}
              options={[{value: ALL, label: 'All documents'}, ...(documents ?? []).map((d) => ({value: d.id, label: d.filename}))]}
            />
            <span className="text-xs tabular-nums text-muted">{runs.loading ? 'Loading…' : pluralize(list.length, 'report')}</span>
          </CardHeader>
          {runs.loading ? (
            <div className="divide-y divide-border" role="status" aria-label="Loading reports">
              {Array.from({length: 4}, (_, index) => (
                <div key={index} className="px-4 py-3">
                  <Skeleton className="h-4" />
                </div>
              ))}
            </div>
          ) : (
            <ReportsTable runs={list} documentNames={names} onOpen={(run) => void navigate(`/evaluations/reports/${run.id}`)} onDelete={setDeleting} />
          )}
          {list.length === 100 ? <p className="border-t border-border px-4 py-2 text-xs text-muted">Showing the latest 100. Pick a document to narrow the list.</p> : null}
        </Card>
      ) : null}
      {!runs.loading && !runs.error && !list.length ? (
        <EmptyState icon={<BarChart3 aria-hidden />} title={documentId ? 'No reports for this document' : 'No reports yet'} description="A report is saved each time you run an evaluation. Approve some questions, then choose Run evaluation on the Questions page.">
          {documentId ? (
            <Button variant="outline" onClick={() => setParams(withParams(params, {document: undefined}), {replace: true})}>
              Show all documents
            </Button>
          ) : (
            <Link to="/evaluations/questions" className={buttonVariants({variant: 'outline'})}>
              Go to Questions
            </Link>
          )}
        </EmptyState>
      ) : null}
      {deleting ? (
        <DeleteEvaluationDialog
          kind="report"
          label={`${names.get(deleting.document_id) ?? 'Deleted document'} · ${formatDateTime(deleting.created_at)}`}
          onDelete={async () => {
            await deleteReport(orgId, deleting.id);
            runs.reload();
            jobs.reload();
            toast.success('Report deleted');
          }}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </ScrollPage>
  );
}

/** /evaluations/reports shows the table of reports; /evaluations/reports/<id> shows one report. */
export function EvaluationReportsPage() {
  const {runId} = useParams();
  return runId ? <EvaluationReportPage key={runId} runId={runId} /> : <ReportsList />;
}
