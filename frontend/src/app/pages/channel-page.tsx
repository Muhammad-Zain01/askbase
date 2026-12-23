import {Radio, Trash2} from 'lucide-react';
import {useState} from 'react';
import {Link, useLocation, useNavigate, useParams} from 'react-router';
import {AppearanceSection} from '@/features/channels/appearance-section';
import {ChangeVersionDialog} from '@/features/channels/change-version-dialog';
import {InstructionsSection, NameSection, StatusSection, VersionSection} from '@/features/channels/common-sections';
import {ApiSections} from '@/features/channels/kinds/api';
import {GmailSections} from '@/features/channels/kinds/gmail';
import {SlackSections} from '@/features/channels/kinds/slack';
import {TelegramSections} from '@/features/channels/kinds/telegram';
import {VapiSections} from '@/features/channels/kinds/vapi';
import {WidgetSections} from '@/features/channels/kinds/widget';
import {WebSections} from '@/features/channels/kinds/web';
import {RemoveChannelDialog} from '@/features/channels/remove-channel-dialog';
import {CHANNEL_TYPES} from '@/features/channels/status';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {useChannelRows} from '@/features/channels/use-channel-rows';
import type {Channel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {BackLink} from '../shell/back-link';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

/** The table's query string, which its links hand over so Back returns to the same filters. */
function tableSearch(state: unknown): string {
  const search = state && typeof state === 'object' && 'search' in state ? state.search : '';
  return typeof search === 'string' && /^\?[\w=&%.+-]*$/.test(search) ? search : '';
}

const CONNECT_LABELS: Record<Channel['kind'], string> = {web: 'Share', widget: 'Install', api: 'API access', vapi: 'Vapi', slack: 'Slack', gmail: 'Gmail', telegram: 'Telegram'};

function tabs(kind: Channel['kind']) {
  return [
    {value: 'general', label: 'General'},
    {value: 'instructions', label: 'Instructions'},
    ...(kind === 'web' || kind === 'widget' ? [{value: 'appearance', label: 'Appearance'}] : []),
    {value: 'connect', label: CONNECT_LABELS[kind]},
  ];
}

/**
 * One channel: its status, then tabs for the sections every channel has and those of its kind. Each
 * section saves on its own and holds its own unsaved edits, so saving one never resets another. The channel comes
 * from the organization's own list, so an id that is not in it, including another organization's, is not found.
 */
export function ChannelPage() {
  const {channelId = ''} = useParams();
  const rows = useChannelRows();
  const location = useLocation();
  const navigate = useNavigate();
  const [removing, setRemoving] = useState(false);
  const [changing, setChanging] = useState(false);
  const back = {pathname: '/channels', search: tableSearch(location.state)};
  const channel = rows.list?.find((item) => item.id === channelId);

  return (
    <ScrollPage>
      <BackLink to={back}>Channels</BackLink>
      {rows.error ? (
        <Alert tone="danger" title="Could not load this channel" action={<Button variant="outline" size="sm" onClick={rows.reload}>Try again</Button>}>
          {rows.error}
        </Alert>
      ) : !rows.list ? (
        <Skeleton role="status" aria-label="Loading channel" className="h-56 rounded-lg" />
      ) : !channel ? (
        <Card>
          <EmptyState icon={<Radio aria-hidden />} title="Channel not found" description="This organization has no channel with this address. It may have been removed.">
            <Link to={back} className={buttonVariants({variant: 'outline', size: 'sm'})}>Back to channels</Link>
          </EmptyState>
        </Card>
      ) : (
        <>
          <PageHeader
            title={channel.name}
            description={`${CHANNEL_TYPES[channel.kind].label} · ${CHANNEL_TYPES[channel.kind].detail}`}
            actions={
              <Button variant="outline" onClick={() => setRemoving(true)}>
                <Trash2 aria-hidden />
                Remove channel
              </Button>
            }
          />
          <StatusSection channel={channel} onChanged={rows.apply} />
          <SettingsTabs id="channel" label="Channel sections" items={tabs(channel.kind)}>
            {(section) => (
              <>
                {/* Every tab stays mounted, so unsaved edits survive a change of tab. */}
                <div hidden={section !== 'general'} className="space-y-6">
                  <VersionSection channel={channel} onChange={() => setChanging(true)} />
                  <NameSection channel={channel} onChanged={rows.apply} />
                </div>
                <div hidden={section !== 'instructions'}>
                  <InstructionsSection channel={channel} onChanged={rows.apply} />
                </div>
                {(channel.kind === 'web' || channel.kind === 'widget') && (
                  <div hidden={section !== 'appearance'}>
                    <AppearanceSection key={channel.id} channel={channel} onChanged={rows.apply} />
                  </div>
                )}
                <div hidden={section !== 'connect'} className="space-y-6">
                  <KindSections channel={channel} onChanged={rows.apply} onReload={rows.reload} />
                </div>
              </>
            )}
          </SettingsTabs>
          {removing && (
            <RemoveChannelDialog
              channel={channel}
              onClose={() => setRemoving(false)}
              onRemoved={(removed) => { rows.drop(removed.id); void navigate(back, {replace: true}); }}
            />
          )}
          {changing && <ChangeVersionDialog channel={channel} onClose={() => setChanging(false)} onChanged={rows.apply} />}
        </>
      )}
    </ScrollPage>
  );
}

function KindSections({channel, onChanged, onReload}: {channel: Channel; onChanged: (channel: Channel) => void; onReload: () => void}) {
  switch (channel.kind) {
    case 'web': return <WebSections channel={channel} />;
    case 'widget': return <WidgetSections channel={channel} onChanged={onChanged} />;
    case 'api': return <ApiSections channel={channel} onKeysChanged={onReload} />;
    case 'vapi': return <VapiSections channel={channel} onChanged={onChanged} onReload={onReload} />;
    case 'slack': return <SlackSections channel={channel} onChanged={onChanged} onReload={onReload} />;
    case 'gmail': return <GmailSections channel={channel} onChanged={onChanged} onReload={onReload} />;
    case 'telegram': return <TelegramSections channel={channel} onChanged={onChanged} onReload={onReload} />;
  }
}
