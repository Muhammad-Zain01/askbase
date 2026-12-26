import {useState} from 'react';
import {Link} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, listKeys, removeMember, type KeyEntry, type Member} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {toast} from '@/ui/toast';

/** Confirms removing someone. Their channel keys keep working, and they may have kept a copy, so admins are told how many.
 * The keys they made for agents stop. */
export function RemoveMember({member, mine, isAdmin, onRemoved, onClose}: {member: Member; mine: boolean; isAdmin: boolean; onRemoved: () => void; onClose: () => void}) {
  const orgId = useOrgId();
  const keys = useResource(isAdmin && !mine ? 'api-keys' : null, (signal) => listKeys(orgId, signal));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await removeMember(orgId, member.userId);
      toast.success(mine ? 'You left the organization' : `${member.name} was removed`);
      onClose();
      onRemoved();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <ConfirmSheet
      title={mine ? 'Leave this organization?' : `Remove ${member.name}?`}
      description={mine ? 'You lose access to it straight away. An admin can add you again.' : 'They lose access to this organization straight away. Their account and other organizations stay.'}
      action={mine ? 'Leave organization' : 'Remove from organization'}
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={() => void confirm()}
    >
      <CreatedKeys keys={keys.data} failed={Boolean(keys.error)} email={member.email} />
    </ConfirmSheet>
  );
}

export function CreatedKeys({keys, failed, email}: {keys?: KeyEntry[]; failed: boolean; email: string}) {
  const theirs = keys?.filter((key) => !key.revokedAt && key.createdBy?.email === email) ?? [];
  const count = theirs.filter((key) => key.access.kind === 'channel').length;
  const agents = theirs.filter((key) => key.access.kind === 'workspace' && key.access.status === 'active').length;
  const link = <Link to="/settings#keys" className="text-link">Review API keys</Link>;
  if (failed) return <Alert tone="warning">Could not check for API keys they created. Keys for channels keep working. {link}</Alert>;
  return (
    <>
      {count > 0 && (
        <Alert tone="warning" title={`They created ${pluralize(count, 'channel key')} that still ${count === 1 ? 'works' : 'work'}`}>
          They may have kept a copy. {link}
        </Alert>
      )}
      {agents > 0 && <Alert tone="warning">{`${pluralize(agents, 'agent key')} they created will stop working.`}</Alert>}
    </>
  );
}
