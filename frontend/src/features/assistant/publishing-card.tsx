import {useState} from 'react';
import {Link} from 'react-router';
import {ExternalLink, Power} from 'lucide-react';
import {errorMessage, type Assistant} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {CopyField} from './copy-field';
import {hostedUrl} from './embed';

export function PublishingCard({
  orgId,
  assistant,
  disabled,
  onPublish,
}: {
  orgId: string;
  assistant: Assistant;
  disabled: boolean;
  onPublish: (published: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const {published, liveRelease} = assistant;

  async function change() {
    setBusy(true);
    setError('');
    try {
      await onPublish(!published);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Public access" description="Turning access on or off affects the hosted chat, website widget and API immediately." />
      <div className="divide-y divide-border">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          {liveRelease === null ? (
            <>
              <p className="text-sm">Publish a release before turning on public access.</p>
              <Link to="/releases" className={buttonVariants()}>
                Go to Releases
              </Link>
            </>
          ) : (
            <>
              <div>
                <p role="status" className="text-sm font-medium">
                  {published ? 'Public access is on' : 'Public access is off'}
                </p>
                <p className="mt-1 text-xs text-muted">Visitors use release {liveRelease}. Draft changes stay private.</p>
              </div>
              <Button variant={published ? 'outline' : 'primary'} loading={busy} disabled={disabled} onClick={() => void change()}>
                <Power aria-hidden />
                {published ? 'Turn off' : 'Turn on'}
              </Button>
            </>
          )}
        </CardContent>
        {error && (
          <div className="p-(--pad)">
            <Alert tone="danger">{error}</Alert>
          </div>
        )}
        {published && liveRelease !== null && (
          <>
            <CopyField row label="Hosted link" value={hostedUrl(orgId)} hint="Anyone with this link can chat with your assistant." />
            <div className="flex flex-wrap items-center gap-4 px-(--pad) py-3 text-sm">
              <a href={hostedUrl(orgId)} target="_blank" rel="noopener" className="text-link inline-flex items-center gap-1">
                Open chat <ExternalLink aria-hidden className="size-3.5" />
              </a>
              <Link to="/assistant#widget" className="text-link">
                Embed on a website
              </Link>
              <Link to="/assistant#api-keys" className="text-link">
                Manage API keys
              </Link>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
