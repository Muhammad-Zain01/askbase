import {Play, RotateCw} from 'lucide-react';
import {useState} from 'react';
import {Elapsed, type TestState} from '@/features/settings/connection-test';
import {errorMessage} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {ChannelPanel} from '../channel-section';

/**
 * Asks the provider to confirm the saved credentials. The test records its outcome on the channel, so `onTested`
 * lets the page show whether it now needs attention. It saves nothing and changes no other section.
 */
export function ConnectionTestSection({provider, ask, progress, run, onTested}: {
  provider: 'Slack' | 'Gmail' | 'Telegram';
  /** What the test does, in a sentence. */
  ask: string;
  /** What it is doing while it runs. */
  progress: string;
  /** Resolves to the sentence that tells who the credentials belong to. */
  run: () => Promise<string>;
  onTested: () => void;
}) {
  const [test, setTest] = useState<TestState>({status: 'idle'});
  const [result, setResult] = useState('');
  const testing = test.status === 'testing';

  async function start() {
    if (testing) return;
    setTest({status: 'testing', started: Date.now()});
    try {
      setResult(await run());
      setTest({status: 'success'});
    } catch (caught) {
      setTest({status: 'failed', message: errorMessage(caught)});
    } finally {
      onTested();
    }
  }

  return (
    <ChannelPanel
      title="Connection test"
      description={ask}
      actions={
        <Button variant="outline" size="sm" className="min-w-36" loading={testing} onClick={() => void start()}>
          {testing ? 'Testing…' : test.status === 'failed' ? <><RotateCw aria-hidden /> Try again</> : <><Play aria-hidden /> Test connection</>}
        </Button>
      }
    >
      {test.status === 'idle' && <p className="text-sm text-muted">Not tested in this visit.</p>}
      {test.status === 'testing' && <Alert title={`Testing ${provider}`} action={<Elapsed started={test.started} />}>{progress}</Alert>}
      {test.status === 'success' && <Alert tone="success" title="Connection verified">{result}</Alert>}
      {test.status === 'failed' && <Alert tone="danger" title={`${provider} connection test failed`}>{test.message}</Alert>}
    </ChannelPanel>
  );
}
