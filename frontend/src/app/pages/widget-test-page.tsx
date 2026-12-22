import {ArrowLeft, Radio} from 'lucide-react';
import {useState, type FormEvent, type ReactNode} from 'react';
import {Link, useParams, useSearchParams} from 'react-router';
import {channelPath} from '@/features/channels/channel-path';
import {useChannels} from '@/features/channels/use-channels';
import {testDocument, testWebsite} from '@/features/channels/widget-test';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {InfoTip} from '@/ui/info-tip';
import {Input} from '@/ui/input';
import {Skeleton} from '@/ui/skeleton';

/**
 * The saved widget as visitors get it, over the website in `?url=` or alone. It is a real chat. The page is for signed-in
 * owners and admins, so it cannot be used to show other websites to strangers under this address.
 */
export function WidgetTestPage() {
  const {channelId = ''} = useParams();
  const [search] = useSearchParams();
  const channels = useChannels();
  const channel = channels.data?.find((item) => item.id === channelId && item.kind === 'widget');
  const asked = search.get('url') ?? '';
  const website = asked ? testWebsite(asked) : null;

  if (channels.error) {
    return (
      <Centered>
        <Alert tone="danger" title="Could not load this widget" action={<Button variant="outline" size="sm" onClick={channels.reload}>Try again</Button>}>
          {channels.error}
        </Alert>
      </Centered>
    );
  }
  if (!channels.data) return <Skeleton role="status" aria-label="Loading widget" className="m-4 h-24" />;
  if (!channel) {
    return (
      <Centered>
        <EmptyState icon={<Radio aria-hidden />} title="Widget not found" description="This organization has no widget with this address. It may have been removed.">
          <Link to="/channels" className={buttonVariants({variant: 'outline', size: 'sm'})}>Back to channels</Link>
        </EmptyState>
      </Centered>
    );
  }
  const back = `${channelPath(channel.id)}#appearance`;
  if (!channel.enabled) {
    return (
      <Centered>
        <EmptyState icon={<Radio aria-hidden />} title="This widget is off" description="Turn it on to test it. The test page uses the real chat.">
          <Link to={back} className={buttonVariants({variant: 'outline', size: 'sm'})}>Open widget settings</Link>
        </EmptyState>
      </Centered>
    );
  }

  const page = testDocument(channel.id, website);
  return (
    <main className="flex h-full flex-col">
      <h1 className="sr-only">Test {channel.name}</h1>
      <TestBar key={asked} asked={asked} invalid={!!asked && !website} back={back} />
      {/* A new address gets a new frame, so it adds no step to this tab's history. */}
      <iframe key={page} title="Widget test page" srcDoc={page} className="min-h-0 w-full flex-1 bg-surface" />
    </main>
  );
}

function TestBar({asked, invalid, back}: {asked: string; invalid: boolean; back: string}) {
  const [, setSearch] = useSearchParams();
  const [address, setAddress] = useState(asked);
  const [error, setError] = useState(invalid);

  const show = (event: FormEvent) => {
    event.preventDefault();
    const text = address.trim();
    const website = testWebsite(text);
    if (text && !website) return setError(true);
    setSearch(website ? {url: website} : {}, {replace: true});
  };

  return (
    <header className="shrink-0 border-b border-border bg-surface px-3 py-2">
      <form onSubmit={show} noValidate className="flex items-center gap-2">
        <Link to={back} aria-label="Back to widget settings" className={buttonVariants({variant: 'ghost', size: 'icon-sm'})}>
          <ArrowLeft aria-hidden />
        </Link>
        <Input className="h-8 max-w-xl flex-1" aria-label="Website address" inputMode="url" autoCapitalize="none" spellCheck={false}
          placeholder="https://example.com" maxLength={2048} value={address} aria-invalid={error || undefined}
          aria-describedby={error ? 'website-error' : undefined}
          onChange={(event) => { setAddress(event.target.value); setError(false); }} />
        <Button type="submit" variant="outline" size="sm">Show website</Button>
        <span className="hidden text-xs text-muted md:inline">Real chat: messages are saved and can use your tools.</span>
        <InfoTip label="this test page" side="bottom">
          <p>This uses the saved settings of the widget and answers like it does for visitors.</p>
          <p>Some websites refuse to be shown inside another page and stay blank. The widget still works over them.</p>
          <p>After installing, check the widget on your website too. This page does not test its allowed websites.</p>
        </InfoTip>
      </form>
      {error && <p id="website-error" role="alert" className="mt-1 pl-10 text-xs text-danger">Enter a website address that starts with https://.</p>}
    </header>
  );
}

function Centered({children}: {children: ReactNode}) {
  return <main className="grid h-full place-items-center p-4"><div className="w-full max-w-md">{children}</div></main>;
}
