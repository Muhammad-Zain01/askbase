import {ExternalLink} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {WidgetChannel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';
import {widgetTestPath} from './channel-path';
import {testWebsite, WEBSITE_ERROR} from './widget-test';

/** Asks which website to try the saved widget on, then opens its test page in a new tab. */
export function OpenTestPage({channel, unsaved}: {channel: WidgetChannel; unsaved: boolean}) {
  const [opened, setOpened] = useState(false);
  // Kept while the channel page is open, so testing again starts from the same website.
  const [address, setAddress] = useState(channel.allowedOrigins[0] ?? '');
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const website = testWebsite(address);
    if (address.trim() && !website) return setError(WEBSITE_ERROR);
    window.open(widgetTestPath(channel.id, website ?? undefined), '_blank', 'noopener');
    setOpened(false);
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => { setError(undefined); setOpened(true); }}><ExternalLink aria-hidden />Open test page</Button>
      {opened && (
        <FormSheet title="Open test page" description="Try the real widget on your website before you install it. It opens in a new tab."
          action="Open test page" busy={false} disabled={false} noValidate onSubmit={submit} onClose={() => setOpened(false)}>
          {unsaved && <Alert tone="warning" title="You have unsaved changes">The test page shows the saved settings. Save first to see your changes there.</Alert>}
          <Field label="Which website should it open on?" hint="Leave empty to see only the widget." error={error}>
            {(props) => (
              <Input {...props} autoFocus inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="https://example.com" maxLength={2048}
                value={address} onChange={(event) => { setAddress(event.target.value); setError(undefined); }} />
            )}
          </Field>
        </FormSheet>
      )}
    </>
  );
}
