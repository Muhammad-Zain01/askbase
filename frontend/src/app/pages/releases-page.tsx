import {useState} from 'react';
import {Link} from 'react-router';
import {Rocket} from 'lucide-react';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {ReleaseDialog, type ReleaseAction} from '@/features/releases/release-dialog';
import {ReleasesTable} from '@/features/releases/releases-table';
import {LatestSummary} from '@/features/releases/latest-summary';
import {useReleases} from '@/features/releases/use-releases';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function ReleasesPage() {
  const isAdmin = useIsAdmin();
  const releases = useReleases();
  const [action, setAction] = useState<ReleaseAction | null>(null);
  const list = releases.data ?? [];
  const latest = list[0];

  return (
    <ScrollPage>
      <PageHeader
        title="Releases"
        description="Publish the draft to give visitors a stable copy of your knowledge."
        info="Ingestion changes the draft. Publishing copies the draft into a release that never changes, without embedding anything again. Each channel serves either the latest release or one you pin on the Channels page."
        actions={
          isAdmin ? (
            <Button onClick={() => setAction({kind: 'publish'})}>
              <Rocket aria-hidden />
              Publish release
            </Button>
          ) : undefined
        }
      />
      {releases.error ? (
        <Alert tone="danger" title="Could not load releases" action={<Button variant="outline" size="sm" onClick={releases.reload}>Try again</Button>}>
          {releases.error}
        </Alert>
      ) : null}
      {releases.loading ? <Skeleton className="h-36" role="status" aria-label="Loading releases" /> : null}
      {!releases.loading && !releases.error && list.length === 0 ? (
        <Card>
          <EmptyState icon={<Rocket aria-hidden />} title="Nothing published yet" description="Add and index some sources, then publish the draft to create the first release.">
            <Link to="/knowledge" className={buttonVariants({variant: 'outline', size: 'sm'})}>Go to Knowledge</Link>
          </EmptyState>
        </Card>
      ) : null}
      {latest ? <LatestSummary release={latest} /> : null}
      {list.length > 0 ? (
        <ReleasesTable
          releases={list}
          onDelete={isAdmin ? (release) => setAction({kind: 'delete', release}) : undefined}
        />
      ) : null}
      {isAdmin && action ? <ReleaseDialog action={action} onClose={() => setAction(null)} onSuccess={releases.reload} /> : null}
    </ScrollPage>
  );
}
