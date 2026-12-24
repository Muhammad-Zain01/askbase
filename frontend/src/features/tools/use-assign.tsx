import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {updateTools, type WebTool} from '@/lib/api/tools';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import type {useToolAction} from './use-tool-action';
import {assign} from './web-tools';

/** Gives web tools to an app or turns them off. Turning off page reading also stops single-page imports, so it asks first. */
export function useAssign({busy, error, run, clearError}: ReturnType<typeof useToolAction>) {
  const org = useOrgId();
  const [asking, setAsking] = useState<WebTool[] | null>(null);
  const save = (tools: WebTool[], provider: string | null) => void run(() => updateTools(org, assign(tools, provider)), () => setAsking(null));
  return {
    asking: asking !== null,
    onAssign: (tools: WebTool[], provider: string | null) => {
      if (provider || !tools.includes('scraper')) return save(tools, provider);
      clearError();
      setAsking(tools);
    },
    dialog: asking && (
      <ConfirmSheet
        title={asking.length > 1 ? 'Turn off all its tools?' : 'Turn off page reading?'}
        description="Draft chat can no longer open pages, and single pages can no longer be imported with this app. Your connection and indexed pages stay in place."
        action="Turn off"
        busy={busy}
        error={error}
        onClose={() => { clearError(); setAsking(null); }}
        onConfirm={() => save(asking, null)}
      />
    ),
  };
}
