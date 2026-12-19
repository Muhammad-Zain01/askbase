import {SlidersHorizontal} from 'lucide-react';
import {useState} from 'react';
import {Link, useLocation, useNavigate} from 'react-router';
import {AddChannelDrawer} from '@/features/channels/add-channel-drawer';
import {AnswerSettingsDrawer} from '@/features/channels/answer-settings-drawer';
import {ChannelsCard} from '@/features/channels/channels-card';
import {channelPath} from '@/features/channels/channel-path';
import {ChangeVersionDialog} from '@/features/channels/change-version-dialog';
import {RemoveChannelDialog} from '@/features/channels/remove-channel-dialog';
import {useAssistant} from '@/features/channels/use-assistant';
import {useChannelRows} from '@/features/channels/use-channel-rows';
import {useChannelToggle} from '@/features/channels/use-channel-toggle';
import type {Assistant, Channel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Sheet} from '@/ui/sheet';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

/**
 * Where the assistant is offered: a table of the channels the organization has added, as many of a kind as it needs.
 * One channels request loads it and filtering happens on that list. A channel's name opens its own page; the switch,
 * Change version and Remove act from the row. Answer settings are saved separately from every channel.
 */
export function ChannelsPage() {
  const rows = useChannelRows();
  const assistant = useAssistant();
  const {hash, search} = useLocation();
  const navigate = useNavigate();
  const [saved, setSaved] = useState<Assistant | null>(null);
  const [removing, setRemoving] = useState<Channel | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  const toggle = useChannelToggle(rows.apply);
  const current = saved ?? assistant.data;
  const {list} = rows;
  // Answer settings keep their own drawer, opened by /channels#answers (the Tools page links to it).
  const answersOpen = decodeURIComponent(hash.slice(1)) === 'answers';
  const changingChannel = list?.find((item) => item.id === changing);
  // Every channel follows the latest version until it is pinned, so any channel tells whether one exists.
  const hasVersion = !!list?.some((item) => item.version !== null);
  const error = rows.error ?? assistant.error;

  const addButton = (
    <AddChannelDrawer channels={list} onAdded={channel => { rows.apply(channel); void navigate(channelPath(channel.id)); }} />
  );

  function closeAnswers() {
    void navigate({search, hash: ''}, {preventScrollReset: true, replace: true});
  }

  return (
    <ScrollPage>
      <PageHeader
        title="Channels"
        info="Choose where people can reach your assistant. Each channel has its own switch and version."
        actions={
          <>
            <Button variant="outline" disabled={!current} onClick={() => void navigate({search, hash: 'answers'}, {preventScrollReset: true})}>
              <SlidersHorizontal aria-hidden />
              Answer settings
            </Button>
            {/* With no channels the empty state offers the same button, so there is only one. */}
            {(!list || list.length > 0) && addButton}
          </>
        }
      />
      {toggle.failure && <Alert tone="danger">{toggle.failure}</Alert>}
      {error && (
        <Alert tone="danger" title="Could not load channels" action={<Button variant="outline" size="sm" onClick={() => { rows.reload(); assistant.reload(); }}>Try again</Button>}>
          {error}
        </Alert>
      )}
      {list && list.length > 0 && !hasVersion && (
        <Alert tone="warning">
          Publish a version before turning a channel on.{' '}
          <Link to="/versions" className="text-link">Go to Versions</Link>
        </Alert>
      )}
      {!rows.error && (
        <ChannelsCard
          channels={list}
          addButton={addButton}
          pending={toggle.pending}
          onToggle={(channel) => void toggle.toggle(channel)}
          onChangeVersion={(channel) => setChanging(channel.id)}
          onRemove={setRemoving}
        />
      )}
      {removing && <RemoveChannelDialog channel={removing} onClose={() => setRemoving(null)} onRemoved={(channel) => { rows.drop(channel.id); setRemoving(null); }} />}
      {changingChannel && <ChangeVersionDialog channel={changingChannel} onClose={() => setChanging(null)} onChanged={rows.apply} />}
      <Sheet open={answersOpen && !!current} onOpenChange={(next) => !next && closeAnswers()}>
        {current && <AnswerSettingsDrawer saved={current} channels={rows.error ? undefined : list} onSaved={setSaved} onPublished={rows.reload} />}
      </Sheet>
    </ScrollPage>
  );
}
