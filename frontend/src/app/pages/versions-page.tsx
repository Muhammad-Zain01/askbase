import {useState} from 'react';
import {Link} from 'react-router';
import {Rocket} from 'lucide-react';
import type {Version} from '@/lib/api';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {RenameVersionDialog} from '@/features/versions/rename-version-dialog';
import {VersionDialog, type VersionAction} from '@/features/versions/version-dialog';
import {VersionsTable} from '@/features/versions/versions-table';
import {LatestSummary} from '@/features/versions/latest-summary';
import {useVersions} from '@/features/versions/use-versions';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Tile} from '@/ui/tile';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function VersionsPage() {
  const isAdmin = useIsAdmin();
  const versions = useVersions();
  const [action, setAction] = useState<VersionAction | null>(null);
  const [renaming, setRenaming] = useState<Version | null>(null);
  const list = versions.data ?? [];
  const latest = list[0];

  return (
    <ScrollPage>
      <PageHeader
        title="Versions"
        info={
          <>
            <p><strong>Publish</strong> saves a named copy of the draft for visitors without indexing again. Only the name and note can change later.</p>
            <p><strong>Save as new version</strong> reuses the same knowledge with different answer settings.</p>
            <p><strong>Channels</strong> can follow the latest version or stay pinned to one version.</p>
            <p>Each new version keeps the newest ones and any in use. Older ones are removed.</p>
          </>
        }
        actions={
          isAdmin ? (
            <Button onClick={() => setAction({kind: 'publish'})}>
              <Rocket aria-hidden />
              Publish version
            </Button>
          ) : undefined
        }
      />
      {versions.error ? (
        <Alert tone="danger" title="Could not load versions" action={<Button variant="outline" size="sm" onClick={versions.reload}>Try again</Button>}>
          {versions.error}
        </Alert>
      ) : null}
      {versions.loading ? <Skeleton className="h-29 rounded-xl" role="status" aria-label="Loading versions" /> : null}
      {!versions.loading && !versions.error && list.length === 0 ? (
        <Tile>
          <EmptyState icon={<Rocket aria-hidden />} title="Nothing published yet" description="Add and index some sources, then publish the draft to create the first version.">
            <Link to="/knowledge" className={buttonVariants({variant: 'outline', size: 'sm'})}>Go to Knowledge</Link>
          </EmptyState>
        </Tile>
      ) : null}
      {latest ? <LatestSummary version={latest} /> : null}
      {list.length > 0 ? (
        <VersionsTable
          versions={list}
          onRename={isAdmin ? setRenaming : undefined}
          onSave={isAdmin ? (version) => setAction({kind: 'save', version}) : undefined}
          onDelete={isAdmin ? (version) => setAction({kind: 'delete', version}) : undefined}
        />
      ) : null}
      {isAdmin && action ? <VersionDialog action={action} onClose={() => setAction(null)} onSuccess={versions.reload} /> : null}
      {isAdmin && renaming ? <RenameVersionDialog version={renaming} onClose={() => setRenaming(null)} onSuccess={versions.reload} /> : null}
    </ScrollPage>
  );
}
