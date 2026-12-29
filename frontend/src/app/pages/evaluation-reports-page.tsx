import {useState} from 'react';
import {Link, useNavigate, useParams} from 'react-router';
import {BarChart3} from 'lucide-react';
import {DeleteEvaluationDialog} from '@/features/evaluations/delete-evaluation-dialog';
import {ReportsTable} from '@/features/evaluations/reports-table';
import {useRuns} from '@/features/evaluations/use-evaluation-data';
import {useJobs} from '@/features/jobs/jobs-context';
import {useOrgId} from '@/features/organizations/organization-context';
import {targetLabel} from '@/features/versions/target';
import {deleteRun, type Run} from '@/lib/api/evaluations';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {Tile, TileTable} from '@/ui/tile';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {EvaluationReportPage} from './evaluation-report-page';

function ReportsList() {
  const orgId = useOrgId();
  const navigate = useNavigate();
  const jobs = useJobs();
  const runs = useRuns();
  const [deleting, setDeleting] = useState<Run | null>(null);

  return (
    <ScrollPage>
      <PageHeader title="Reports" />
      {runs.error ? (
        <Alert tone="danger" title="Could not load reports" action={<Button size="sm" variant="outline" onClick={runs.reload}>Try again</Button>}>
          {runs.error}
        </Alert>
      ) : null}
      {runs.loading ? <Skeleton className="h-64 rounded-xl" role="status" aria-label="Loading reports" /> : null}
      {runs.data ? (
        <Tile>
          {runs.data.length ? (
            <TileTable><ReportsTable runs={runs.data} onOpen={(run) => void navigate(`/evaluations/reports/${run.id}`)} onDelete={setDeleting} /></TileTable>
          ) : (
            <EmptyState icon={<BarChart3 aria-hidden />} title="No reports yet">
              <Link to="/evaluations/questions" className={buttonVariants({variant: 'outline'})}>Go to Questions</Link>
            </EmptyState>
          )}
        </Tile>
      ) : null}
      {deleting ? (
        <DeleteEvaluationDialog
          kind="report"
          label={`${targetLabel(deleting.target)} · ${formatDateTime(deleting.created_at)}`}
          onDelete={async () => {
            await deleteRun(orgId, deleting.id);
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
