import {Alert} from '@/ui/alert';
import {CopyField} from '../copy-field';
import {Instructions, OutsideLink, Term} from '../setup-steps';

/** Everything the app needs except the event URL, which exists only once the channel does. */
const MANIFEST = JSON.stringify({
  display_information: {name: 'AskBase'},
  features: {
    app_home: {home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false},
    bot_user: {display_name: 'AskBase', always_online: true},
  },
  oauth_config: {scopes: {bot: ['app_mentions:read', 'chat:write', 'im:history']}},
}, null, 2);

export function SlackCreateSteps() {
  return (
    <>
      <Alert title="Before you start">
        You need permission to install apps in your Slack workspace. Slack must also be able to reach AskBase at a public HTTPS address.
      </Alert>
      <Instructions items={[
        {title: 'Open your Slack apps', body: <p>Go to <OutsideLink href="https://api.slack.com/apps">api.slack.com/apps</OutsideLink>, choose <Term>Create New App</Term>, then <Term>From a manifest</Term> and pick your workspace.</p>},
        {title: 'Paste this manifest', body: <>
          <p>Select the <Term>JSON</Term> tab, replace what is there, then choose <Term>Next</Term> and <Term>Create</Term>. It sets the bot’s permissions and allows direct messages.</p>
          <CopyField label="App manifest" value={MANIFEST} multiline />
        </>},
        {title: 'Install the app', body: <p>Open <Term>Install App</Term> in the left menu, choose <Term>Install to Workspace</Term> and allow it.</p>},
      ]} />
    </>
  );
}

export function SlackKeySteps() {
  return (
    <Instructions items={[
      {title: 'Copy the bot token', body: <p>Under <Term>OAuth & Permissions</Term>, copy <Term>Bot User OAuth Token</Term>. It starts with <span className="font-mono">xoxb-</span>.</p>},
      {title: 'Copy the signing secret', body: <p>Under <Term>Basic Information → App Credentials</Term>, show and copy <Term>Signing Secret</Term>.</p>},
    ]} />
  );
}

export function SlackEventSteps({webhookUrl}: {webhookUrl: string | null}) {
  return (
    <>
      {!webhookUrl && (
        <Alert tone="warning" title="No public address">
          Set ASKBASE_PUBLIC_URL to the HTTPS address of this installation and restart AskBase. The event URL for Slack appears on this channel’s page once it is set.
        </Alert>
      )}
      <Instructions items={[
        {title: 'Turn on events', body: <p>In your app at <OutsideLink href="https://api.slack.com/apps">api.slack.com/apps</OutsideLink>, open <Term>Event Subscriptions</Term> and switch <Term>Enable Events</Term> on.</p>},
        {title: 'Paste the event URL', body: <>
          <p>Put it in <Term>Request URL</Term> and wait for <Term>Verified</Term>.</p>
          {webhookUrl && <CopyField label="Event URL" value={webhookUrl} />}
        </>},
        {title: 'Subscribe to messages', body: <p>Open <Term>Subscribe to bot events</Term>, add <span className="font-mono">app_mention</span> and <span className="font-mono">message.im</span>, then choose <Term>Save Changes</Term>. If Slack asks you to reinstall the app, do it.</p>},
        {title: 'Turn the channel on and try it', body: <p>Switch this channel on in AskBase. Then send the app a direct message, or invite it to a Slack channel with <span className="font-mono">/invite @AskBase</span> and mention it.</p>},
      ]} />
    </>
  );
}
