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
  /** What the operation does to the service: an HTTP method. */
  method: string;
  detail: string;
}

export interface ToolOptions {
  /** `group` is the app that serves the tool now. A version freezes the tool, not the app. */
  web: {id: WebTool; name: string; detail: string; group: string}[];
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

export const operationKey = (connectorId: string, name: string, method?: string | null) =>
  JSON.stringify([connectorId, name, method ?? null]);

/**
 * What can be chosen: the web capabilities that have an active provider now and the operations that are reviewed and on
 * in Tools now, plus whatever the source version already froze, so saving it again can keep a tool that was since removed.
 */
export function toolOptions(catalog: ToolCatalog | undefined, source?: Version): ToolOptions {
  const frozen = source?.tools;
  const active = new Set<WebTool>(frozen?.web);
  if (catalog) for (const {id} of capabilities) if (catalog[id] && catalog.integrations.some((item) => item.id === catalog[id] && item.verified)) active.add(id);
  const operations = new Map<string, OperationOption>();
  const add = (connectorId: string, connectorName: string, method: string | null, name: string, detail: string) =>
    operations.set(operationKey(connectorId, name), {key: operationKey(connectorId, name, method), connectorId, connectorName, name, method: method ?? 'Read-only', detail});
  for (const connector of catalog?.connectors ?? []) {
    for (const tool of connector.tools) {
      if (tool.enabled && !tool.changed) add(connector.id, connector.name, tool.method, tool.name, tool.description);
    }
  }
  for (const item of frozen?.operations ?? []) if (!operations.has(operationKey(item.connectorId, item.name))) add(item.connectorId, item.connectorName, item.method, item.name, 'Frozen with the source version.');
  const web = capabilities.filter(({id}) => active.has(id)).map(({id, name, detail}) => ({
    id, name, detail, group: catalog?.integrations.find((item) => item.id === catalog[id])?.name ?? 'Web tools',
  }));
  return {web, operations: [...operations.values()]};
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
    operations: source.tools.operations.filter(item => item.method === 'GET')
      .map(item => operationKey(item.connectorId, item.name, item.method)),
  };
}

const frozenKeys = (version: Version, writes?: true) => version.tools.operations.filter((item) => !writes || item.method !== 'GET')
  .map((item) => operationKey(item.connectorId, item.name, item.method));

/** Exactly what a version froze, writes included. Its page starts from this. */
export function frozenSelection(version: Version): ToolSelection {
  return {...selectionFromVersion(version), operations: frozenKeys(version)};
}

export function sameSelection(a: ToolSelection, b: ToolSelection): boolean {
  const key = ({knowledge, web, webCallLimit, operations}: ToolSelection) =>
    JSON.stringify([knowledge, [...web].sort(), web.length ? webCallLimit : null, [...operations].sort()]);
  return key(a) === key(b);
}

/**
 * Splits the tools wanted for a new version. A write the source already froze is taken out of the selection, because
 * every version needs a fresh choice for it, and returned in `confirm` so the drawer can ask for that choice.
 */
export function selectionToSave(source: Version, wanted = frozenSelection(source)): {tools: ToolSelection; confirm: string[]} {
  const writes = new Set(frozenKeys(source, true));
  return {
    tools: {...wanted, operations: wanted.operations.filter((key) => !writes.has(key))},
    confirm: wanted.operations.filter((key) => writes.has(key)),
  };
}

export function toolChoice(selection: ToolSelection, options: ToolOptions): VersionToolChoice {
  const web = options.web.map(({id}) => id).filter((id) => selection.web.includes(id));
  return {
    knowledge: selection.knowledge,
    web,
    ...(web.length && selection.webCallLimit ? {webCallLimit: selection.webCallLimit} : {}),
    operations: options.operations.filter((item) => selection.operations.includes(item.key)).map(({connectorId, name}) => ({connectorId, name})),
  };
}

/** One line for the Versions table. */
export function toolSummary(tools: Version['tools']): string[] {
  const names = new Map<string, string>(capabilities.map(({id, name}) => [id, name]));
  return [
    ...(tools.knowledge ? ['Knowledge'] : []),
    ...tools.web.map((id) => names.get(id) ?? id),
    ...tools.operations.map((item) => `${item.connectorName}: ${item.method ? item.method + " " : ""}${item.name}`),
  ];
}
