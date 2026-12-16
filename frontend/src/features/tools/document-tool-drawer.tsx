import {useState, type ReactNode} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {connectDocuments, disconnectDocuments, type Connected, type DocumentTool} from '@/lib/api/document-tools';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {FileDrop} from '@/ui/file-drop';
import {Field} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {SheetClose, SheetContent} from '@/ui/sheet';
import {toast} from '@/ui/toast';

const FORM_ID = 'document-tool';

function External({href, children}: {href: string; children: ReactNode}) {
  return <a href={href} target="_blank" rel="noreferrer" className="text-fg underline">{children}</a>;
}

export function SetupSteps({id}: {id: DocumentTool['id']}) {
  const steps = id === 'notion' ? [
    <>Open <External href="https://app.notion.com/developers/connections">Notion connections</External> and choose New connection with API token access.</>,
    <>Copy the API token from its Configuration tab.</>,
    <>In Notion, open a page you want to search. From its ••• menu choose Connections and add yours. Pages inside it are included.</>,
  ] : [
    <>Turn on the <External href="https://console.cloud.google.com/apis/library/drive.googleapis.com">Google Drive API</External> in a Google Cloud project.</>,
    <>Create a <External href="https://console.cloud.google.com/iam-admin/serviceaccounts">service account</External>. On its Keys tab add a new JSON key, which downloads a file.</>,
    <>In Google Drive, share a folder with the service account’s email address as Viewer.</>,
  ];
  return (
    <ol className="list-decimal space-y-1.5 pl-4 text-xs text-muted">
      {steps.map((step, index) => <li key={index}>{step}</li>)}
    </ol>
  );
}

export function NothingShared({tool, account}: {tool: DocumentTool; account: string}) {
  return (
    <Alert tone="warning" title="Connected, but nothing is shared yet">
      {tool.id === 'notion'
        ? 'Add this connection to a page in Notion. The assistant can search it as soon as it is shared.'
        : <>Share a Drive folder with <span className="font-mono break-all">{account}</span>. The assistant can search it as soon as it is shared.</>}
    </Alert>
  );
}

export function DocumentToolDrawer({tool, busy, onBusy, onBack, onChanged, onClose}: {
  tool: DocumentTool;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onBack?: () => void;
  /** Reload the list. The drawer may stay open to show what to share next. */
  onChanged: () => void;
  onClose: () => void;
}) {
  const org = useOrgId();
  const [key, setKey] = useState('');
  const [filename, setFilename] = useState('');
  const [pending, setPending] = useState<'connect' | 'disconnect' | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Connected | null>(null);

  async function act(action: 'connect' | 'disconnect') {
    if (busy) return;
    onBusy(true);
    setPending(action);
    setError('');
    setConfirm(false);
    try {
      if (action === 'disconnect') {
        await disconnectDocuments(org, tool.id);
        toast(`${tool.name} disconnected`);
        onChanged();
        onClose();
        return;
      }
      const connected = await connectDocuments(org, tool.id, key.trim() || undefined);
      setKey('');
      setFilename('');
      onChanged();
      if (connected.hasDocuments) {
        toast.success(`${tool.name} is ready in Draft chat`);
        onClose();
      } else setResult(connected);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      onBusy(false);
      setPending(null);
    }
  }

  async function chooseFile(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError('');
    try {
      setKey(await file.text());
      setFilename(file.name);
    } catch {
      setError('Could not read this file. Choose it again.');
    }
  }

  const replacing = !!key.trim();
  const action = !tool.connected ? 'Test and add' : replacing ? 'Test and replace key' : tool.enabled ? 'Test again' : 'Turn on';
  return (
    <SheetContent
      title={tool.connected ? `Configure ${tool.name}` : `Add ${tool.name}`}
      description="Search and read team documents from Draft chat. Visitors never get this tool."
      footer={
        <>
          {onBack && <Button variant="ghost" className="mr-auto" disabled={busy} onClick={onBack}>Back</Button>}
          <SheetClose asChild><Button variant="outline" disabled={busy}>Close</Button></SheetClose>
          <Button type="submit" form={FORM_ID} disabled={busy || (!tool.connected && !replacing)} loading={pending === 'connect'}>{action}</Button>
        </>
      }
    >
      <form id={FORM_ID} noValidate className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        void act('connect');
      }}>
        {tool.connected && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge dot tone={tool.enabled ? 'success' : 'neutral'}>{tool.enabled ? 'Active' : 'Off'}</Badge>
            <span className="min-w-0 break-all text-xs text-muted">{tool.account}</span>
          </div>
        )}
        {result && !result.hasDocuments && <NothingShared tool={tool} account={result.account} />}
        {error && <Alert tone="danger">{error}</Alert>}
        <section className="space-y-2">
          <h3 className="text-sm font-medium">How to get a key</h3>
          <SetupSteps id={tool.id} />
        </section>
        {tool.id === 'notion' ? (
          <Field label="API token" hint={tool.connected ? 'Leave blank to keep the saved token.' : 'Stored encrypted for this organization.'}>
            {(props) => <PasswordInput {...props} value={key} autoComplete="new-password" disabled={busy}
              placeholder={tool.connected ? 'Token saved' : 'Paste the token'} onChange={(event) => setKey(event.target.value)} />}
          </Field>
        ) : (
          <div className="space-y-1.5">
            <p className="text-xs font-medium">JSON key file</p>
            <FileDrop title="Choose the JSON file" accept=".json" multiple={false} disabled={busy} className="px-4 py-4" onFiles={(files) => void chooseFile(files)}
              hint={tool.connected ? 'Choose a file only to replace the saved key' : 'Stored encrypted for this organization'} />
            {filename && <p role="status" className="break-all text-xs">Selected: {filename}</p>}
          </div>
        )}
        <Alert>
          Everyone in this organization can search what you share with this connection.
          {tool.id === 'notion' ? ' Notion searches page titles, so give pages clear names.' : ' Files over 10 MB are not read.'}
        </Alert>
        {tool.connected && (
          <Button variant="ghost" disabled={busy} loading={pending === 'disconnect'}
            onClick={() => (confirm ? void act('disconnect') : setConfirm(true))}>
            {confirm ? 'Confirm disconnect and remove key' : 'Disconnect'}
          </Button>
        )}
      </form>
    </SheetContent>
  );
}
