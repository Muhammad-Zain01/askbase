import {useState} from 'react';
import {Link} from 'react-router';
import {Rocket} from 'lucide-react';
import {useIsAdmin, useOrgId} from '@/features/organizations/organization-context';
import {MakeLiveDialog} from '@/features/releases/make-live-dialog';
import {ReleasesTable} from '@/features/releases/releases-table';
import {LiveSummary} from '@/features/releases/live-summary';
import {useReleases} from '@/features/releases/use-releases';
import {errorMessage, makeReleaseLive, publishRelease, type Release} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function ReleasesPage() {
  const orgId = useOrgId();
  const isAdmin = useIsAdmin();
  const releases = useReleases();
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [making, setMaking] = useState<Release | null>(null);
  const list = releases.data ?? [];
  const live = list.find((release) => release.live);

  const publish = async () => {
    setPublishing(true);
    setPublishError(null);
    try {
      const release = await publishRelease(orgId);
      toast.success(`Release ${release.number} is live`);
      releases.reload();
    } catch (caught) {
      setPublishError(errorMessage(caught));
    } finally {
      setPublishing(false);
    }
  };

  return (
    <ScrollPage>
      <PageHeader
        title="Releases"
        description="Publish the draft to give visitors a stable copy of your knowledge."
        info="Ingestion changes the draft. Publishing copies the draft into a release that never changes, without embedding anything again, and makes it live. Visitors are answered only from the live release. Switch back to an earlier release at any time."
        actions={
          isAdmin ? (
            <Button loading={publishing} onClick={() => void publish()}>
              <Rocket aria-hidden />
              Publish release
            </Button>
          ) : undefined
        }
      />
      {publishError ? (
        <Alert tone="danger" title="Could not publish" action={<Button variant="ghost" size="xs" onClick={() => setPublishError(null)}>Dismiss</Button>}>
          {publishError}
        </Alert>
      ) : null}
      {releases.error ? (
        <Alert tone="danger" title="Could not load releases" action={<Button variant="outline" size="sm" onClick={releases.reload}>Try again</Button>}>
          {releases.error}
        </Alert>
      ) : null}
      {releases.loading ? <Skeleton className="h-36" role="status" aria-label="Loading releases" /> : null}
      {!releases.loading && !releases.error && list.length === 0 ? (
        <Card>
          <EmptyState icon={<Rocket aria-hidden />} title="Nothing published yet" description="Add and index some sources, then publish the draft to create the first release.">
            <Link to="/ingestion" className={buttonVariants({variant: 'outline', size: 'sm'})}>Go to Ingestion</Link>
          </EmptyState>
        </Card>
      ) : null}
      {live ? <LiveSummary release={live} /> : null}
      {list.length > 0 ? <ReleasesTable releases={list} onMakeLive={isAdmin ? setMaking : undefined} /> : null}
      <MakeLiveDialog
        release={making}
        onClose={() => setMaking(null)}
        onConfirm={async (release) => {
          await makeReleaseLive(orgId, release.number);
          toast.success(`Release ${release.number} is live`);
          releases.reload();
        }}
      />
    </ScrollPage>
  );
}
