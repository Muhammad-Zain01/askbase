import {useState} from 'react';
import {Link} from 'react-router';
import {Power} from 'lucide-react';
import {errorMessage, type Assistant} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {toast} from '@/ui/toast';
import {CopyField} from './copy-field';
import {hostedUrl, widgetSnippet} from './embed';

/** Turns the assistant on or off, and gives the links to share while it is on. */
export function PublishingCard({orgId, assistant, onPublish}: {orgId: string; assistant: Assistant; onPublish: (published: boolean) => Promise<void>}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noRelease = assistant.liveRelease === null;

  const change = async (published: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await onPublish(published);
      toast.success(published ? 'The assistant is on' : 'The assistant is off');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Publishing"
        info="While the assistant is on, visitors can use the hosted page and the widget, and servers can call the response endpoint. All of them answer from the live release only. While it is off, they all answer that the assistant is not available."
        actions={
          <Badge tone={assistant.published ? 'success' : 'neutral'} dot>
            {assistant.published ? 'On' : 'Off'}
          </Badge>
        }
      />
      <CardContent className="space-y-4">
        {noRelease ? (
          <Alert tone="info">
            Nothing is published yet. <Link to="/releases" className="font-medium underline underline-offset-4">Publish a release</Link> to turn the assistant on.
          </Alert>
        ) : (
          <p className="text-sm text-muted">Visitors are answered from release {assistant.liveRelease}.</p>
        )}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Button variant={assistant.published ? 'outline' : 'primary'} loading={busy} disabled={noRelease && !assistant.published} onClick={() => void change(!assistant.published)}>
          <Power aria-hidden />
          {assistant.published ? 'Turn off' : 'Turn on'}
        </Button>
        {assistant.published ? (
          <div className="space-y-4 border-t border-border pt-4">
            <CopyField label="Hosted link" value={hostedUrl(orgId)} hint="A chat page you can share." />
            <CopyField label="Widget" multiline value={widgetSnippet(orgId)} hint="Paste before </body> on a website listed under Allowed websites." />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
