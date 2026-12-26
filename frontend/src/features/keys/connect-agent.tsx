import {useState} from 'react';
import {CopyField} from '@/features/channels/copy-field';
import {Alert} from '@/ui/alert';
import {Segmented} from '@/ui/segmented';
import {AGENTS} from './agent-setup';

type Agent = keyof typeof AGENTS;

export function ConnectAgent({secret, address}: {secret: string; address: string | null}) {
  const [agent, setAgent] = useState<Agent>('claude');
  if (!address) return (
    <Alert tone="warning" title="Set the address of this installation">
      This page was opened without HTTPS, so a key sent here could be read on the way. Set ASKBASE_PUBLIC_URL to an HTTPS address, then connect your agent.
    </Alert>
  );
  const {field, hint, rows, text} = AGENTS[agent];
  return (
    <>
      <CopyField label="Address" value={address} hint="Any agent that supports MCP over HTTP can use it with the key." />
      <Segmented aria-label="Agent" size="sm" value={agent} onValueChange={setAgent}
        options={Object.entries(AGENTS).map(([value, item]) => ({value: value as Agent, label: item.label}))} />
      <CopyField key={agent} label={field} value={text(address, secret)} hint={hint} rows={rows} multiline />
    </>
  );
}
