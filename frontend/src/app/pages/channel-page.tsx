import {Ellipsis, Pencil, Radio, Trash2} from 'lucide-react';
import {useState} from 'react';
import {Link, useLocation, useNavigate, useParams} from 'react-router';
import {AppearanceSection} from '@/features/channels/appearance-section';
import {ChangeVersionDialog} from '@/features/channels/change-version-dialog';
import {ChannelIcon} from '@/features/channels/channel-icon';
import {ChannelOverview} from '@/features/channels/channel-overview';
import {InstructionsSection} from '@/features/channels/instructions-section';
import {ApiSections} from '@/features/channels/kinds/api';
import {GmailConnection, GmailSettings} from '@/features/channels/kinds/gmail';
import {SlackConnection, SlackSettings} from '@/features/channels/kinds/slack';
import {TelegramConnection, TelegramSettings} from '@/features/channels/kinds/telegram';
import {VapiConnection, VapiSettings} from '@/features/channels/kinds/vapi';
import {WhatsAppConnection, WhatsAppSettings} from '@/features/channels/kinds/whatsapp';
import {WidgetSections} from '@/features/channels/kinds/widget';
import {WebSections} from '@/features/channels/kinds/web';
import {RemoveChannelDialog} from '@/features/channels/remove-channel-dialog';
import {RenameChannelDialog} from '@/features/channels/rename-channel-dialog';
import {CHANNEL_TYPES} from '@/features/channels/status';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {useChannelRows} from '@/features/channels/use-channel-rows';
import type {Channel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Tile} from '@/ui/tile';
import {EmptyState} from '@/ui/empty-state';
import {Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {Skeleton} from '@/ui/skeleton';
import {BackLink} from '../shell/back-link';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

/** The table's query string, which its links hand over so Back returns to the same filters. */
function tableSearch(state: unknown): string {
  const search = state && typeof state === 'object' && 'search' in state ? state.search : '';
  return typeof search === 'string' && /^\?[\w=&%.+-]*$/.test(search) ? search : '';
}

const CONNECT_LABELS: Partial<Record<Channel['kind'], string>> = {web: 'Share', widget: 'Install', api: 'API access'};
/** These kinds have nothing to set but their instructions. */
const ONLY_INSTRUCTIONS: ReadonlySet<Channel['kind']> = new Set(['web', 'widget', 'api']);

function tabs(kind: Channel['kind']) {
  return [
    {value: 'connect', label: CONNECT_LABELS[kind] ?? 'Connection'},
    ...(kind === 'web' || kind === 'widget' ? [{value: 'appearance', label: 'Appearance'}] : []),
    {value: 'settings', label: ONLY_INSTRUCTIONS.has(kind) ? 'Instructions' : 'Settings'},
  ];
}

/**
 * One channel: what it is doing now, then tabs for how to connect it and what can be set. Each
 * section saves on its own and holds its own unsaved edits, so saving one never resets another. The channel comes
 * from the organization's own list, so an id that is not in it, including another organization's, is not found.
 */
export function ChannelPage() {
  const {channelId = ''} = useParams();
  const rows = useChannelRows();
  const location = useLocation();
  const navigate = useNavigate();
  const [removing, setRemoving] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [changing, setChanging] = useState(false);
  const back = {pathname: '/channels', search: tableSearch(location.state)};
  const channel = rows.list?.find((item) => item.id === channelId);
  const {label, about} = CHANNEL_TYPES[channel?.kind ?? 'web'];

  return (
    <ScrollPage>
      <BackLink to={back}>Channels</BackLink>
      {rows.error ? (
        <Alert tone="danger" title="Could not load this channel" action={<Button variant="outline" size="sm" onClick={rows.reload}>Try again</Button>}>
          {rows.error}
        </Alert>
      ) : !rows.list ? (
        <Skeleton role="status" aria-label="Loading channel" className="h-56 rounded-xl" />
      ) : !channel ? (
        <Tile>
          <EmptyState icon={<Radio aria-hidden />} title="Channel not found" description="This organization has no channel with this address. It may have been removed.">
            <Link to={back} className={buttonVariants({variant: 'outline', size: 'sm'})}>Back to channels</Link>
          </EmptyState>
        </Tile>
      ) : (
        <>
          <PageHeader
            title={channel.name}
            icon={<ChannelIcon kind={channel.kind} size="lg" className="bg-surface" />}
            description={channel.name.startsWith(label) ? about : `${label} · ${about}`}
            actions={
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="Channel actions"><Ellipsis aria-hidden /></Button>
                </MenuTrigger>
                <MenuContent align="end">
                  <MenuItem onSelect={() => setRenaming(true)}><Pencil aria-hidden /> Rename</MenuItem>
                  <MenuSeparator />
                  <MenuItem tone="danger" onSelect={() => setRemoving(true)}><Trash2 aria-hidden /> Remove channel</MenuItem>
                </MenuContent>
              </Menu>
            }
          />
          <ChannelOverview channel={channel} onChanged={rows.apply} onChangeVersion={() => setChanging(true)} />
          <SettingsTabs id="channel" label="Channel sections" items={tabs(channel.kind)}>
            {(section) => (
              <>
                {/* Every tab stays mounted, so unsaved edits survive a change of tab. */}
                <div hidden={section !== 'connect'} className="space-y-3.5 md:space-y-5">
                  <KindConnection channel={channel} onChanged={rows.apply} onReload={rows.reload} />
                </div>
                {(channel.kind === 'web' || channel.kind === 'widget') && (
                  <div hidden={section !== 'appearance'}>
                    <AppearanceSection key={channel.id} channel={channel} onChanged={rows.apply} />
                  </div>
                )}
                <div hidden={section !== 'settings'} className="space-y-3.5 md:space-y-5">
                  <InstructionsSection channel={channel} onChanged={rows.apply} />
                  <KindSettings channel={channel} onChanged={rows.apply} />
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
          {renaming && <RenameChannelDialog channel={channel} onClose={() => setRenaming(false)} onChanged={rows.apply} />}
          {changing && <ChangeVersionDialog channel={channel} onClose={() => setChanging(false)} onChanged={rows.apply} />}
        </>
      )}
    </ScrollPage>
  );
}

function KindConnection({channel, onChanged, onReload}: {channel: Channel; onChanged: (channel: Channel) => void; onReload: () => void}) {
  switch (channel.kind) {
    case 'web': return <WebSections channel={channel} />;
    case 'widget': return <WidgetSections channel={channel} onChanged={onChanged} />;
    case 'api': return <ApiSections channel={channel} onKeysChanged={onReload} />;
    case 'vapi': return <VapiConnection channel={channel} onReload={onReload} />;
    case 'slack': return <SlackConnection channel={channel} onChanged={onChanged} onReload={onReload} />;
    case 'gmail': return <GmailConnection channel={channel} onChanged={onChanged} onReload={onReload} />;
    case 'telegram': return <TelegramConnection channel={channel} onChanged={onChanged} onReload={onReload} />;
    case 'whatsapp': return <WhatsAppConnection channel={channel} onChanged={onChanged} onReload={onReload} />;
  }
}

function KindSettings({channel, onChanged}: {channel: Channel; onChanged: (channel: Channel) => void}) {
  switch (channel.kind) {
    case 'vapi': return <VapiSettings channel={channel} onChanged={onChanged} />;
    case 'slack': return <SlackSettings channel={channel} onChanged={onChanged} />;
    case 'gmail': return <GmailSettings channel={channel} onChanged={onChanged} />;
    case 'telegram': return <TelegramSettings channel={channel} onChanged={onChanged} />;
    case 'whatsapp': return <WhatsAppSettings channel={channel} onChanged={onChanged} />;
    default: return null;
  }
}
