import {Link} from 'react-router';
import {hostedUrl, widgetSnippet} from '@/features/assistant/embed';
import {Alert} from '@/ui/alert';
import {CodeBlock} from './code-block';
import {BASE_URL, guidePath, type Guide} from './guide';

const shortcuts = [
  {slug: 'setup', title: 'Set up AskBase', detail: 'Install with Docker and create your first organization.'},
  {slug: 'sources', title: 'Add sources', detail: 'Index files and web pages, then check a cited answer.'},
  {slug: 'widget', title: 'Website widget', detail: 'Embed a chat window on your website.'},
  {slug: 'api', title: 'Developer API', detail: 'Ask a question from your own server.'},
];

export const guides: Guide[] = [
  {
    slug: '', group: 'Getting started', label: 'Introduction',
    title: 'AskBase documentation',
    summary: 'AskBase is a self-hosted assistant that answers questions using your documents and websites. You can check the sources behind each answer before sharing it with visitors.',
    sections: [
      {id: 'start', title: 'Where to start', body: (
        <div className="grid gap-2 sm:grid-cols-2">
          {shortcuts.map(({slug, title, detail}) => (
            <Link key={slug} to={guidePath(slug)} className="pressable focus-ring rounded-lg border border-border p-3 hover:border-(--edge-strong) hover:bg-surface-alt">
              <div className="text-sm font-medium text-fg">{title}</div>
              <div className="mt-0.5 text-xs text-muted">{detail}</div>
            </Link>
          ))}
        </div>
      )},
      {id: 'workflow', title: 'From draft to live', body: (
        <ol>
          <li><strong>Build a draft.</strong> Add sources to your organization and ask questions in Chat. Open a citation to check the original passage.</li>
          <li><strong>Check the answers.</strong> Use <Link to={guidePath('evaluations')}>evaluations</Link> to compare answers with your team’s reference answers.</li>
          <li><strong>Publish a release.</strong> <Link to={guidePath('publishing')}>Turn on the assistant</Link> to share the live version. Later edits stay in the draft until you publish again.</li>
        </ol>
      )},
    ],
  },
  {
    slug: 'setup', group: 'Getting started', label: 'Setup',
    title: 'Set up AskBase',
    summary: 'Use the same Docker installer on a laptop or a VPS. If your team already runs AskBase, ask an administrator to add you under Team.',
    sections: [
      {id: 'docker', title: 'Install with Docker', body: <>
        <p>Use Git and Bash on macOS or Linux. The installer checks Docker and Compose, and can offer to install them on Ubuntu, Debian or macOS with Homebrew. The containers include Python and Node.js build tools.</p>
        <CodeBlock samples={[{label: 'Terminal', language: 'bash', code: `git clone https://github.com/Muhammad-Zain01/askbase.git
cd askbase
./setup.sh`}]} />
        <p>Wait for the services to become ready. If setup stops, follow the reported instructions and rerun <code>./setup.sh</code>. It keeps your settings and data.</p>
      </>},
      {id: 'private', title: 'Connect privately', body: <>
        <p>On your own machine, open <code>http://127.0.0.1:8000</code>. For a VPS, first run this on your computer with your SSH username and server address. Keep the tunnel open and visit the same local address.</p>
        <CodeBlock samples={[{label: 'Terminal', language: 'bash', code: 'ssh -N -L 8000:127.0.0.1:8000 USER@SERVER'}]} />
        <Alert tone="warning" title="Keep it private until setup is done">The first person to complete the wizard becomes the owner.</Alert>
      </>},
      {id: 'owner', title: 'Create the first organization', body: <>
        <ol>
          <li>In the setup wizard, enter your name, email and a password of at least 10 characters.</li>
          <li>Name the organization and select a model provider. Enter your provider key and choose a chat model.</li>
          <li>Review the indexing settings. Keep the defaults for your first test and finish setup.</li>
        </ol>
        <p>Next, <Link to={guidePath('sources')}>upload a sample document</Link> and check your first answer.</p>
      </>},
      {id: 'https', title: 'Enable HTTPS on a VPS', body: <>
        <p>After creating the owner, point your domain to the server and allow inbound traffic on ports 80 and 443. Run this on the VPS with your domain if you want AskBase to manage HTTPS through Caddy.</p>
        <CodeBlock samples={[{label: 'Terminal', language: 'bash', code: './setup.sh https askbase.example.com'}]} />
        <p>Open your HTTPS address and sign in. If you manage your own proxy, set <code>ASKBASE_PUBLIC_URL</code> in <code>.env</code>, rerun the installer and proxy to port 8000 on loopback instead.</p>
      </>},
      {id: 'manage', title: 'Manage your installation', body: <>
        <p>Run <code>./setup.sh status</code> to check service health or <code>./setup.sh logs</code> to follow the logs. Use <code>stop</code>, <code>start</code> or <code>restart</code> to manage the services.</p>
        <p>Run <code>./setup.sh backup</code> for a private snapshot. Services stop briefly while it runs. Protect the archive in <code>backups/</code> because it includes your data and encryption key.</p>
        <p>Use <code>./setup.sh update</code> on a clean Git checkout. When updates are available, it makes a backup before updating and rebuilding.</p>
      </>},
    ],
  },
  {
    slug: 'sources', group: 'Guides', label: 'Sources & chat',
    title: 'Add sources and test chat',
    summary: 'Start with one file you know well. AskBase splits the text into passages and indexes them in your organization’s draft.',
    sections: [
      {id: 'files', title: 'Upload a document', body: <>
        <p>Open <strong>Ingestion → Add source</strong> and choose Documents. Select a text-based PDF, Markdown or plain text file up to 2 MiB. Review the selection and submit the upload.</p>
        <p>For a first test, use <code>sample-support-handbook.md</code> from the project folder.</p>
      </>},
      {id: 'web', title: 'Index web pages', body: <p>Choose the website option in <strong>Add source</strong>. Enter a public HTTP or HTTPS address. Import a single page or select the relevant pages from the site before starting the job.</p>},
      {id: 'tools', title: 'Connect a web tool', body: <>
        <p>Chat can search again when it needs more evidence. A greeting can skip retrieval. Choose a chat model that supports tool calls and JSON output.</p>
        <ol>
          <li>An owner or admin opens <strong>Settings → Integrations</strong>, chooses Firecrawl or Context.dev and saves a key with allowed HTTPS origins such as <code>https://docs.example.org</code>.</li>
          <li>Test a direct public page on an allowed site. Tests and page reads can cost credits. Open <strong>Tools → Add tool</strong>, select the verified integration under <strong>Web page reader</strong> and confirm. Use <strong>Activity settings</strong> to choose who sees tool calls.</li>
          <li>Include the full page URL in a draft chat question. Use a direct link without a query or fragment. The provider receives the URL and the chat model receives the excerpt.</li>
        </ol>
        <p>Chat leaves the index unchanged. To share a page with visitors, import it through <strong>Add source</strong>, select the provider for a single page and publish the draft. Visitors only search the live release.</p>
      </>},
      {id: 'chat', title: 'Check a cited answer', body: <ol>
        <li>Wait for indexing to finish in <strong>Jobs</strong>. If the job fails, review the error before retrying.</li>
        <li>Open <strong>Chat</strong> and ask a question about your file. For the sample, ask “How long is the Larkwell trial?” The answer should be 21 days.</li>
        <li>Open a citation to verify the passage. Choose <strong>Inspect retrieval</strong> to see what other text AskBase found.</li>
      </ol>},
    ],
  },
  {
    slug: 'evaluations', group: 'Guides', label: 'Evaluations',
    title: 'Evaluate answers',
    summary: 'Keep a set of questions with known answers so you can check the draft before publishing a change.',
    sections: [
      {id: 'questions', title: 'Prepare questions', body: <p>In <strong>Evaluations → Questions</strong>, add a question and a reference answer or generate suggestions from your sources. Check each suggestion against the original text, edit it if needed and approve the questions you want to use.</p>},
      {id: 'run', title: 'Run an evaluation', body: <p>Choose the draft to test your latest edits or a specific release to check a published version. Run the evaluation with approved questions and follow its progress in Jobs.</p>},
      {id: 'reports', title: 'Read a report', body: <p>In <strong>Reports</strong>, open a run and compare the generated answers with the references. If a detail is missing, check whether the retrieved passages contained it. Update your sources or settings and rerun the same questions to compare results.</p>},
    ],
  },
  {
    slug: 'publishing', group: 'Guides', label: 'Publishing',
    title: 'Publish an assistant',
    summary: 'An owner or administrator can make a tested release available through a hosted page, a website widget or the API.',
    sections: [
      {id: 'release', title: 'Publish a release', body: <p>Review the draft and the instructions in <strong>Assistant → Answers</strong>. In <strong>Releases</strong>, select <strong>Publish release</strong> and wait for publication to finish. This creates a fixed copy of the draft and makes it the live release.</p>},
      {id: 'enable', title: 'Turn on public access', body: <p>In <strong>Assistant → Visitors</strong>, choose whether to show sources. Open <strong>Sharing</strong>, select <strong>Turn on</strong> and copy the hosted link. Anyone with the link can use the published assistant.</p>},
      {id: 'test', title: 'Test the hosted link', body: <>
        <p>Open the link in a private browser window and ask a question you tested in Chat. The link has this format.</p>
        <CodeBlock samples={[{label: 'Hosted chat', language: 'text', code: hostedUrl('YOUR_ORG_ID', BASE_URL)}]} />
        <p>For an embedded experience, install the <Link to={guidePath('widget')}>website widget</Link>. For a server integration, use the <Link to={guidePath('api')}>Developer API</Link>.</p>
      </>},
    ],
  },
  {
    slug: 'widget', group: 'Guides', label: 'Website widget',
    title: 'Embed the website widget',
    summary: 'Give visitors a chat window on your site. The widget uses the same live release as your hosted assistant.',
    sections: [
      {id: 'origins', title: 'Allow your website', body: <p>First <Link to={guidePath('publishing')}>publish and enable the assistant</Link>. In <strong>Assistant → Widget → Allowed websites</strong>, add the exact origin of the website, such as <code>https://www.example.com</code>. Include a nonstandard port if needed. Leave out paths and save the change.</p>},
      {id: 'snippet', title: 'Install the script', body: <>
        <p>Copy the embed code from <strong>Assistant → Widget</strong> and paste it before the closing <code>&lt;/body&gt;</code> tag on your site. Use an AskBase address reachable by visitors. The widget needs no API key.</p>
        <CodeBlock samples={[{label: 'HTML', language: 'text', code: widgetSnippet('YOUR_ORG_ID', BASE_URL)}]} />
      </>},
      {id: 'verify', title: 'Verify the widget', body: <p>Reload the site and send a test question. If the widget fails to connect, compare the browser’s scheme, host and port with the saved origin. The domains <code>example.com</code> and <code>www.example.com</code> need separate entries.</p>},
    ],
  },
];
