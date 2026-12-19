// The tools a version freezes. Mirrors backend/app/services/version_tools.py: knowledge is on by default, and each active
// web capability and each reviewed remote operation is off until the person chooses it.
import {capabilities} from '@/features/tools/web-tools';
import type {Version, VersionToolChoice} from '@/lib/api/versions';
import type {ToolCatalog, WebTool} from '@/lib/api/tools';

export interface OperationOption {
  key: string;
  connectorId: string;
  connectorName: string;
  name: string;
  /** What the operation does to the service: an HTTP method, a database action or a read-only MCP operation. */
  method: string;
  review?: string;
  label?: string;
  audience?: {members: boolean; channels: string[]};
  detail: string;
}

export interface ToolOptions {
  web: {id: WebTool; name: string; detail: string}[];
  operations: OperationOption[];
}

export interface ToolSelection {
  knowledge: boolean;
  web: WebTool[];
  /** Web calls per turn, or null to keep the default. Sent only when a web capability is chosen. */
  webCallLimit: number | null;
  /** Operation keys include the method displayed when selected. */
  operations: string[];
}

export const operationKey = (connectorId: string, name: string, method?: string | null, review?: string) =>
  JSON.stringify([connectorId, name, method ?? null, ...(review ? [review] : [])]);

/**
 * What can be chosen: the web capabilities that have an active provider now and the operations that are reviewed and on
 * in Tools now, plus whatever the source version already froze, so saving it again can keep a tool that was since removed.
 */
export function toolOptions(catalog: ToolCatalog | undefined, source?: Version): ToolOptions {
  const frozen = source?.tools;
  const active = new Set<WebTool>(frozen?.web);
  if (catalog) for (const {id} of capabilities) if (catalog[id] && catalog.integrations.some((item) => item.id === catalog[id] && item.verified)) active.add(id);
  const operations = new Map<string, OperationOption>();
  const add = (connectorId: string, connectorName: string, method: string | null, name: string, detail: string, review?: string, label?: string, audience?: OperationOption['audience']) =>
    operations.set(operationKey(connectorId, name), {key: operationKey(connectorId, name, method, review), review, label, audience, connectorId, connectorName, name, method: method ?? 'Read-only', detail});
  for (const connector of catalog?.connectors ?? []) {
    for (const tool of connector.tools) {
      if (connector.suspended || tool.stale || tool.held || tool.changed) continue;
      if (connector.kind === 'supabase') {
        if (tool.review && (tool.enabled || (tool.effect === 'read' && frozen?.operations.some(o => o.connectorId === connector.id && o.name === tool.name)))) {
          add(connector.id, connector.name, tool.action?.toUpperCase() ?? null, tool.name,
            'askbase.' + tool.destination + (tool.effect === 'write' ? ' · Confirmation required. ' : ' · ') + tool.description,
            tool.review, tool.label ?? undefined, {members: !!tool.members, channels: tool.channels ?? []});
        }
      } else if (tool.enabled) add(connector.id, connector.name, tool.method, tool.name, tool.description);
    }
  }
  for (const item of frozen?.operations ?? []) if (item.kind !== 'supabase' && !operations.has(operationKey(item.connectorId, item.name))) add(item.connectorId, item.connectorName, item.method, item.name, 'Frozen with the source version.');
  return {web: capabilities.filter(({id}) => active.has(id)), operations: [...operations.values()]};
}

/** A new version starts with the knowledge only. Saving a version again starts from what it froze. */
export function selectionFromVersion(source?: Version): ToolSelection {
  if (!source) return {knowledge: true, web: [], webCallLimit: null, operations: []};
  return {
    knowledge: source.tools.knowledge,
    web: [...source.tools.web],
    webCallLimit: source.tools.webCallLimit,
    // A write needs an explicit opt-in even on Save. Include the method in the key so
    // a delayed catalog response cannot turn a selected read into a selected write.
    operations: source.tools.operations.filter(item => item.kind === 'mcp' || item.method === 'GET' || (item.kind === 'supabase' && item.effect === 'read'))
      .map(item => operationKey(item.connectorId, item.name, item.method, item.review)),
  };
}

export function toolChoice(selection: ToolSelection, options: ToolOptions): VersionToolChoice {
  const web = options.web.map(({id}) => id).filter((id) => selection.web.includes(id));
  return {
    knowledge: selection.knowledge,
    web,
    ...(web.length && selection.webCallLimit ? {webCallLimit: selection.webCallLimit} : {}),
    operations: options.operations.filter((item) => selection.operations.includes(item.key)).map(({connectorId, name, review}) => ({connectorId, name, ...(review ? {review} : {})})),
  };
}

/** One line for the Versions table. */
export function toolSummary(tools: Version['tools']): string[] {
  const names = new Map<string, string>(capabilities.map(({id, name}) => [id, name]));
  return [
    ...(tools.knowledge ? ['Knowledge'] : []),
    ...tools.web.map((id) => names.get(id) ?? id),
    ...tools.operations.map((item) => `${item.connectorName}: ${item.method ? item.method + " " : ""}${item.label ?? item.name}`),
  ];
}
