import {useState} from 'react';
import {ExternalLink} from 'lucide-react';
import {useOrgId} from '@/features/organizations/organization-context';
import {WebsiteInputs} from '@/features/settings/allowed-websites';
import {websiteFields, type WebsiteField} from '@/features/settings/website-fields';
import {errorMessage, MAX_ORIGINS, updateChannel, type Channel, type WebChannel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field} from '@/ui/input';
import {SheetClose} from '@/ui/sheet';
import {ChannelDrawer} from '../channel-drawer';
import {CopyField} from '../copy-field';
import {hostedUrl, widgetSnippet} from '../embed';
import {checkOrigins, normalizeOrigin, sameOrigins} from '../origins';

/** Web chat: the hosted page, and the widget for the websites listed here. */
export function WebDrawer({channel, onChanged}: {channel: WebChannel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [fields, setFields] = useState<WebsiteField[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const shown = fields ?? websiteFields(channel.allowedOrigins);
  const checked = checkOrigins(shown);
  const dirty = !!checked.error || !sameOrigins(checked.origins, channel.allowedOrigins);
  const live = channel.enabled && channel.release !== null;

  async function save() {
    if (saving || checked.error || !dirty) return;
    setSaving(true);
    setError('');
    try {
      onChanged(await updateChannel(orgId, 'web', {allowedOrigins: checked.origins}));
      setFields(null);
      setJustSaved(true);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ChannelDrawer
      title="Web chat"
      description="A hosted chat page and a widget you can embed on your websites."
      channel={channel}
      footer={
        <>
          <span role="status" className="mr-auto text-xs text-muted">{dirty ? 'Unsaved changes' : justSaved ? 'Saved' : ''}</span>
          {dirty ? (
            <Button variant="ghost" disabled={saving} onClick={() => { setFields(null); setError(''); }}>Discard changes</Button>
          ) : (
            <SheetClose asChild><Button variant="outline">Close</Button></SheetClose>
          )}
          <Button variant={dirty ? 'primary' : 'outline'} loading={saving} disabled={!!checked.error || !dirty} onClick={() => void save()}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {live ? (
          <>
            <CopyField label="Hosted link" value={hostedUrl(orgId)} hint="Anyone with this link can chat with your assistant." />
            <a href={hostedUrl(orgId)} target="_blank" rel="noopener" className="text-link inline-flex items-center gap-1 text-sm">
              Open chat <ExternalLink aria-hidden className="size-3.5" />
            </a>
            <CopyField label="Embed code" multiline value={widgetSnippet(orgId)} hint="Paste before </body> on each allowed website." />
          </>
        ) : (
          <p className="text-sm text-muted">The hosted link and embed code appear once Web chat is on.</p>
        )}
        <Field label="Allowed websites" error={checked.error}
          hint={`Websites that may embed the widget. Add up to ${MAX_ORIGINS} without page paths. For local testing, include the port, e.g. http://localhost:3000.`}>
          {(props) => (
            <WebsiteInputs id={props.id} describedBy={props['aria-describedby']} fields={shown} onChange={setFields} normalize={normalizeOrigin} limit={MAX_ORIGINS} />
          )}
        </Field>
        {error && <Alert tone="danger" title="Changes were not saved">{error}</Alert>}
      </div>
    </ChannelDrawer>
  );
}
