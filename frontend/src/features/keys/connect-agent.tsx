import {useState} from 'react';
import {CopyField} from '@/features/channels/copy-field';
import {useOrgId} from '@/features/organizations/organization-context';
import {getMcpAddress} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {agentAddress, AGENTS, KEY_PLACEHOLDER, type Agent} from './agent-setup';

/** Loads the address of this installation and shows the steps for the agent the person picks. */
export function ConnectSteps({secret, lost}: {secret?: string; lost?: string}) {
  const orgId = useOrgId();
  const site = useResource('mcp-address', (signal) => getMcpAddress(orgId, signal));
  const [agent, setAgent] = useState<Agent>('claude');
  if (site.data) return <ConnectAgent address={agentAddress(site.data.address)} secret={secret} lost={lost} agent={agent} onAgentChange={setAgent} />;
  if (site.error) return <Alert tone="danger" title="Could not load the address" action={<Button variant="outline" size="sm" onClick={site.reload}>Try again</Button>}>{site.error}</Alert>;
  return <Skeleton role="status" aria-label="Loading the address" className="h-40 rounded-xl" />;
}

/** The address and what to run for each agent. Without `secret` the command holds a placeholder, and `lost` says what to put there. */
export function ConnectAgent({address, secret, lost = `Replace ${KEY_PLACEHOLDER} with an MCP key.`, agent, onAgentChange}: {
  address: string | null; secret?: string; lost?: string; agent: Agent; onAgentChange: (agent: Agent) => void;
}) {
  if (!address) return (
    <Alert tone="warning" title="Set the address of this installation">
      This page was opened without HTTPS, so a key sent here could be read on the way. Set ASKBASE_PUBLIC_URL to an HTTPS address, then connect your agent.
    </Alert>
  );
  const {field, hint, rows, text} = AGENTS[agent];
  const command = text(address, secret ?? KEY_PLACEHOLDER);
  return (
    <>
      <CopyField label="Address" value={address} hint="Any agent that supports MCP over HTTP can use it with an MCP key." />
      <Segmented aria-label="Agent" size="sm" value={agent} onValueChange={onAgentChange}
        options={Object.entries(AGENTS).map(([value, {label, Mark}]) => ({value: value as Agent, label, mark: <Mark />}))} />
      <CopyField key={agent} label={field} value={command} rows={rows} multiline fit
        hint={command.includes(KEY_PLACEHOLDER) ? lost : hint} />
    </>
  );
}
