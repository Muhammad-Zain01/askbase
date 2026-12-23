import {useState} from 'react';
import {errorMessage} from '@/lib/api';

/** One change at a time to the organization's tools: it reloads the catalog afterwards and keeps a safe error message. */
export function useToolAction(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<unknown>, done?: () => void) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      done?.();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
      reload();
    }
  }
  return {busy, error, run, clearError: () => setError('')};
}
