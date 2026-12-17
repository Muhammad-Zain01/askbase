import {useEffect, useRef, useState} from 'react';
import {errorMessage} from '@/lib/api/http';
import {testModelKey, type ConnectionTest} from '@/lib/api/settings';
import {Button} from '@/ui/button';

type Props = Omit<ConnectionTest, 'api_key'> & {
  orgId?: string;
  apiKey: string;
  rows?: boolean;
  saved: boolean;
  active?: boolean;
};

export function KeyTest({orgId, apiKey, rows, role, provider, slot, saved, active = true}: Props) {
  const request = useRef<AbortController | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [tested, setTested] = useState<{apiKey: string; provider: string; slot: string} | null>(null);
  if (tested && (!active || tested.apiKey !== apiKey || tested.provider !== provider || tested.slot !== slot)) {
    setTested(null);
    setMessage(null);
  }
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, [orgId, role, provider, slot, apiKey, active]);

  const test = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setTested({apiKey, provider, slot});
    setMessage('');
    try {
      await testModelKey(orgId, {role, provider, slot, api_key: apiKey.trim() || undefined}, controller.signal);
      if (!controller.signal.aborted) setMessage('Key accepted. Model access is checked during use.');
    } catch (error) {
      if (!controller.signal.aborted) setMessage(errorMessage(error));
    }
  };
  return (
    <div className={rows ? 'space-y-1 px-(--pad) py-3' : 'space-y-1'}>
      <Button variant="outline" size="sm" type="button" loading={message === ''}
        disabled={!apiKey.trim() && !saved} onClick={() => void test()}>Test {role} key</Button>
      <p role="status" className="text-xs text-muted">{message || (message === '' ? 'Checking…' : 'Checks authentication without sending content.')}</p>
    </div>
  );
}
