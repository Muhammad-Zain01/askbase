import {useState} from 'react';
import {Link, useNavigate, useParams, useSearchParams} from 'react-router';
import {BarChart3} from 'lucide-react';
import {useDocuments} from '@/features/documents/documents-context';
import {DeleteEvaluationDialog} from '@/features/evaluations/delete-evaluation-dialog';
import {useJobs} from '@/features/jobs/jobs-context';
import {ReportsTable} from '@/features/evaluations/reports-table';
import {useRuns} from '@/features/evaluations/use-evaluation-data';
import {withParams} from '@/features/evaluations/url-state';
import {deleteReport, type EvalRun} from '@/lib/api/evaluations';
import {formatDateTime, pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Tile, TileTable, TileToolbar} from '@/ui/tile';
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
        info="Review scores and individual answers from past evaluation runs."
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
      {runs.loading || list.length || !runs.error ? (
        <Tile>
          {list.length || documentId ? (
            <TileToolbar>
              <Select
                pill
                className="w-full sm:w-64"
                aria-label="Document"
                value={documentId || ALL}
                onValueChange={(id) => setParams(withParams(params, {document: id === ALL ? undefined : id}), {replace: true})}
                options={[{value: ALL, label: 'All documents'}, ...(documents ?? []).map((d) => ({value: d.id, label: d.filename}))]}
              />
              {runs.loading ? null : <span className="ml-auto text-xs text-muted tabular-nums">{list.length === 100 ? 'Latest 100 reports' : pluralize(list.length, 'report')}</span>}
            </TileToolbar>
          ) : null}
          {runs.loading ? (
            <div className="space-y-2.5" role="status" aria-label="Loading reports">
              {Array.from({length: 4}, (_, index) => <Skeleton key={index} className="h-12 rounded-lg" />)}
            </div>
          ) : list.length ? (
            <TileTable><ReportsTable runs={list} documentNames={names} onOpen={(run) => void navigate(`/evaluations/reports/${run.id}`)} onDelete={setDeleting} /></TileTable>
          ) : (
            <EmptyState icon={<BarChart3 aria-hidden />} title={documentId ? 'No reports for this document' : 'No reports yet'} description="Each evaluation you run saves a report. Approve some questions first, then choose Run evaluation.">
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
          )}
        </Tile>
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
