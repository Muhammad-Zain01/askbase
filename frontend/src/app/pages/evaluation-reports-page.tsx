import {useState} from 'react';
import {Link, useNavigate, useParams, useSearchParams} from 'react-router';
import {BarChart3, ListChecks} from 'lucide-react';
import {useDocuments} from '@/features/documents/documents-context';
import {DeleteEvaluationDialog} from '@/features/evaluations/delete-evaluation-dialog';
import {GuideSheet} from '@/features/evaluations/guide-sheet';
import {useJobs} from '@/features/jobs/jobs-context';
import {ReportsTable} from '@/features/evaluations/reports-table';
import {SectionNav} from '@/features/evaluations/section-nav';
import {useRuns} from '@/features/evaluations/use-evaluation-data';
import {withParams} from '@/features/evaluations/url-state';
import {deleteReport, type EvalRun} from '@/lib/api/evaluations';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {EvaluationReportPage} from './evaluation-report-page';

const ALL = 'all';

function ReportsList() {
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
      <SectionNav />
      <PageHeader
        title="Reports"
        description="Every evaluation you have run, saved as it was. Open one to see its scores, what they mean, and how each question did."
        actions={
          <>
            <GuideSheet />
            <Link to="/evaluations/questions" className={buttonVariants({variant: 'outline'})}>
              <ListChecks aria-hidden />
              Go to Questions
            </Link>
          </>
        }
      />
      <Select
        className="w-full sm:w-72"
        aria-label="Document"
        value={documentId || ALL}
        onValueChange={(id) => setParams(withParams(params, {document: id === ALL ? undefined : id}), {replace: true})}
        options={[{value: ALL, label: 'All documents'}, ...(documents ?? []).map((d) => ({value: d.id, label: d.filename}))]}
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
      {runs.loading ? (
        <div className="space-y-2" role="status" aria-label="Loading reports">
          {Array.from({length: 3}, (_, index) => (
            <Skeleton key={index} className="h-14" />
          ))}
        </div>
      ) : null}
      {list.length ? <ReportsTable runs={list} documentNames={names} onOpen={(run) => void navigate(`/evaluations/reports/${run.id}`)} onDelete={setDeleting} /> : null}
      {list.length === 100 ? <p className="text-xs text-muted">Showing the latest 100. Pick a document to narrow the list.</p> : null}
      {!runs.loading && !runs.error && !list.length ? (
        <EmptyState icon={<BarChart3 aria-hidden />} title="No reports yet" description="A report is saved each time you run an evaluation. Approve some questions, then choose Run evaluation on the Questions page.">
          <Link to="/evaluations/questions" className={buttonVariants({variant: 'outline'})}>
            Go to Questions
          </Link>
        </EmptyState>
      ) : null}
      {deleting ? (
        <DeleteEvaluationDialog
          kind="report"
          label={`${names.get(deleting.document_id) ?? 'Deleted document'} · ${formatDateTime(deleting.created_at)}`}
          onDelete={async () => {
            await deleteReport(deleting.id);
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
