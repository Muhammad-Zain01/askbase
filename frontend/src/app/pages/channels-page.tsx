import {SlidersHorizontal} from 'lucide-react';
import {useState} from 'react';
import {Link, useLocation, useNavigate} from 'react-router';
import {AnswerSettingsDrawer} from '@/features/channels/answer-settings-drawer';
import {ChannelsTable} from '@/features/channels/channels-table';
import {ChangeReleaseDialog} from '@/features/channels/change-release-dialog';
import {useAssistant} from '@/features/channels/use-assistant';
import {useChannels} from '@/features/channels/use-channels';
import {ApiDrawer} from '@/features/channels/kinds/api';
import {SlackDrawer} from '@/features/channels/kinds/slack';
import {WebDrawer} from '@/features/channels/kinds/web';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, updateChannel, type Assistant, type Channel, type ChannelKind} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Sheet} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

type Panel = ChannelKind | 'answers' | null;
const PANELS: Panel[] = ['web', 'api', 'slack', 'answers'];

/**
 * Where the assistant is offered. One channels request and one assistant request load the page; opening a channel's
 * drawer sends none. Answer settings are saved separately from each channel, so neither resets the other.
 */
export function ChannelsPage() {
  const orgId = useOrgId();
  const channels = useChannels();
  const assistant = useAssistant();
  const {hash} = useLocation();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [saved, setSaved] = useState<Assistant | null>(null);
  const current = saved ?? assistant.data;
  // The drawer lives in the address, so links such as /channels#answers open it and Back closes it.
  const requested = hash.slice(1) as Panel;
  const panel = PANELS.includes(requested) ? requested : null;
  // A saved row replaces its old copy until the next load, which is the server's own answer.
  const [patch, setPatch] = useState<{source: Channel[] | undefined; rows: Channel[]}>({source: undefined, rows: []});
  const rows = patch.source === channels.data ? patch.rows : [];
  const list = channels.data?.map((item) => rows.find((row) => row.kind === item.kind) ?? item);
  const hasRelease = !!list?.some((item) => item.release !== null);
  const [changing, setChanging] = useState<ChannelKind | null>(null);
  const changingChannel = list?.find((item) => item.kind === changing);

  function open(next: Panel) {
    void navigate({hash: next ?? ''}, {preventScrollReset: true});
  }

  function changed(channel: Channel) {
    setPatch({source: channels.data, rows: [...rows.filter((row) => row.kind !== channel.kind), channel]});
  }

  async function toggle(channel: Channel) {
    if (busy) return;
    setBusy(true);
    setFailure('');
    try {
      changed(await updateChannel(orgId, channel.kind, {enabled: !channel.enabled}));
    } catch (caught) {
      setFailure(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  const error = channels.error ?? assistant.error;
  const reloadAll = () => { channels.reload(); assistant.reload(); };
  const web = list?.find((item) => item.kind === 'web');
  const api = list?.find((item) => item.kind === 'api');
  const slack = list?.find((item) => item.kind === 'slack');

  return (
    <ScrollPage>
      <div className="max-w-3xl space-y-5">
        <PageHeader
          title="Channels"
          description="Choose where people can use your assistant. Each channel has its own switch."
          actions={
            <Button variant="outline" disabled={!current} onClick={() => open('answers')}>
              <SlidersHorizontal aria-hidden />
              Answer settings
            </Button>
          }
        />
        {failure && <Alert tone="danger">{failure}</Alert>}
        {error && (
          <Alert tone="danger" title="Could not load channels" action={<Button variant="outline" size="sm" onClick={reloadAll}>Try again</Button>}>
            {error}
          </Alert>
        )}
        {!error && (!list || !current) && <Skeleton role="status" aria-label="Loading channels" className="h-40 rounded-lg" />}
        {list && current && (
          <>
            {!hasRelease && (
              <Alert tone="warning">
                Publish a release before turning a channel on.{' '}
                <Link to="/releases" className="text-link">Go to Releases</Link>
              </Alert>
            )}
            <ChannelsTable channels={list} hasRelease={hasRelease} busy={busy} onToggle={(channel) => void toggle(channel)} onOpen={open} onChangeRelease={(channel) => setChanging(channel.kind)} />
          </>
        )}
        {changingChannel && <ChangeReleaseDialog channel={changingChannel} onClose={() => setChanging(null)} onChanged={changed} />}
        <Sheet open={panel === 'web' && !!web} onOpenChange={(next) => !next && open(null)}>
          {web?.kind === 'web' && <WebDrawer channel={web} onChanged={changed} />}
        </Sheet>
        <Sheet open={panel === 'api' && !!api} onOpenChange={(next) => !next && open(null)}>
          {api?.kind === 'api' && <ApiDrawer channel={api} onKeysChanged={channels.reload} />}
        </Sheet>
        <Sheet open={panel === 'slack' && !!slack} onOpenChange={(next) => !next && open(null)}>
          {slack?.kind === 'slack' && <SlackDrawer channel={slack} onChanged={changed} onReload={channels.reload} />}
        </Sheet>
        <Sheet open={panel === 'answers' && !!current} onOpenChange={(next) => !next && open(null)}>
          {current && (
            <AnswerSettingsDrawer
              saved={current}
              onSaved={setSaved}
              onPublished={channels.reload}
            />
          )}
        </Sheet>
      </div>
    </ScrollPage>
  );
}
