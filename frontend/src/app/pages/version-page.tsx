import {useState} from 'react';
import {MoreHorizontal, Pencil, Rocket} from 'lucide-react';
import {Link, useNavigate, useParams} from 'react-router';
import {useChannels} from '@/features/channels/use-channels';
import {useIsAdmin, useOrgId} from '@/features/organizations/organization-context';
import {RenameVersionDialog} from '@/features/versions/rename-version-dialog';
import {versionLabel} from '@/features/versions/target';
import {useVersions} from '@/features/versions/use-versions';
import {VersionActions} from '@/features/versions/version-actions';
import {VersionDetails} from '@/features/versions/version-details';
import {VersionDialog, type VersionAction} from '@/features/versions/version-dialog';
import {versionPath} from '@/features/versions/version-path';
import {VersionToolList, VersionToolsCard} from '@/features/versions/version-tools-card';
import {getTools} from '@/lib/api/tools';
import {formatDateTime} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Tile} from '@/ui/tile';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {BackLink} from '../shell/back-link';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

/**
 * One version: what it froze, and its tools. Nothing here edits the version except its name and note. Another choice of
 * tools goes through the save drawer into a new version, whose page opens next. The version comes from the
 * organization's own list, so a number that is not in it is not found.
 */
export function VersionPage() {
  const {number} = useParams();
  const orgId = useOrgId();
  const isAdmin = useIsAdmin();
  const navigate = useNavigate();
  const versions = useVersions();
  const channels = useChannels(isAdmin);
  const catalog = useResource(isAdmin ? orgId : null, (signal) => getTools(orgId, signal));
  const [action, setAction] = useState<VersionAction | null>(null);
  const [renaming, setRenaming] = useState(false);
  const list = versions.data ?? [];
  const version = list.find((item) => String(item.number) === number);

  return (
    <ScrollPage>
      <BackLink to="/versions">Versions</BackLink>
      {versions.error ? (
        <Alert tone="danger" title="Could not load this version" action={<Button variant="outline" size="sm" onClick={versions.reload}>Try again</Button>}>{versions.error}</Alert>
      ) : null}
      {version ? (
        <>
          <PageHeader
            title={version.name}
            description={
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>#{version.number} · Published {formatDateTime(version.createdAt)}</span>
                {version === list[0] ? <Badge tone="success" dot>Latest</Badge> : null}
              </span>
            }
            actions={isAdmin ? (
              <>
                <Button variant="outline" onClick={() => setRenaming(true)}><Pencil aria-hidden /> Rename</Button>
                <VersionActions version={version} only={list.length < 2} onSave={() => setAction({kind: 'save', version})} onDelete={() => setAction({kind: 'delete', version})}>
                  <Button variant="outline" size="icon" aria-label={`Actions for ${versionLabel(version)}`}><MoreHorizontal aria-hidden /></Button>
                </VersionActions>
              </>
            ) : undefined}
          />
          <VersionDetails version={version} channels={channels.data} />
          {isAdmin
            ? <VersionToolsCard key={version.number} version={version} catalog={catalog} onSave={(tools) => setAction({kind: 'save', version, tools})} />
            : <VersionToolList version={version} />}
          {isAdmin && action ? (
            <VersionDialog action={action} tools={catalog} channels={channels.data} onClose={() => setAction(null)}
              onSuccess={(created) => {
                versions.reload();
                channels.reload();
                void navigate(created ? versionPath(created.number) : '/versions', {replace: !created});
              }} />
          ) : null}
          {isAdmin && renaming ? <RenameVersionDialog version={version} onClose={() => setRenaming(false)} onSuccess={versions.reload} /> : null}
        </>
      ) : versions.loading || versions.refreshing ? (
        <Skeleton role="status" aria-label="Loading version" className="h-56 rounded-xl" />
      ) : versions.error ? null : (
        <Tile>
          <EmptyState icon={<Rocket aria-hidden />} title="Version not found" description="This organization has no version with this number. It may have been deleted.">
            <Link to="/versions" className={buttonVariants({variant: 'outline', size: 'sm'})}>Back to versions</Link>
          </EmptyState>
        </Tile>
      )}
    </ScrollPage>
  );
}
