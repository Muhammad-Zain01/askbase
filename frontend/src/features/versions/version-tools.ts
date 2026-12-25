// The tools a version freezes. Mirrors backend/app/services/version_tools.py: knowledge is on by default, and each active
// web capability and each reviewed remote operation is off until the person chooses it.
import {APPS} from '@/features/integrations/apps';
import {capabilities} from '@/features/tools/web-tools';
import type {Version, VersionToolChoice} from '@/lib/api/versions';
import type {Connector, ToolCatalog, WebTool} from '@/lib/api/tools';

export interface OperationOption {
  key: string;
  connectorId: string;
  connectorName: string;
  name: string;
  /** What people see, and the app it comes from or "Custom". */
  label: string;
  group: string;
  /** What the operation does to the service: an HTTP method. */
  method: string;
  badge?: string;
}

export interface ToolOptions {
  /** `group` is the app that serves the tool now. A version freezes the tool, not the app. */
  web: {id: WebTool; name: string; group: string}[];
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

/** Every tool that can be chosen, in the order it is shown, with the selection that adding or removing it gives. */
export function choices(options: ToolOptions, tools: ToolSelection) {
  const change = <K extends 'web' | 'operations'>(field: K, item: ToolSelection[K][number]) => (on: boolean): ToolSelection => {
    const rest = (tools[field] as string[]).filter((value) => value !== item);
    return {...tools, [field]: on ? [...rest, item] : rest};
  };
  // A Custom API is known by its name. The operation's own name helps only when it has several.
  const single = (id: string) => options.operations.filter(({connectorId}) => connectorId === id).length === 1;
  return [
    {key: 'knowledge', label: 'Knowledge', group: 'Built-in', badge: undefined, on: tools.knowledge, toggle: (knowledge: boolean): ToolSelection => ({...tools, knowledge})},
    ...options.web.map(({id, name, group}) => ({key: id as string, label: name, group, badge: undefined, on: tools.web.includes(id), toggle: change('web', id)})),
    ...options.operations.map(({key, label, group, badge, connectorId, connectorName}) => ({key, label: group === 'Custom' && single(connectorId) ? connectorName : label, group, badge, on: tools.operations.includes(key), toggle: change('operations', key)})),
  ];
}

const appName = (kind: Connector['kind']) => APPS.find(({id}) => id === kind)?.name;

/** An app's tools have names of their own. A Custom API's operation is known by its connection. */
const operationLabel = (kind: Connector['kind'], connectorName: string, name: string, label?: string | null) =>
  appName(kind) ? label ?? name : `${connectorName}: ${name}`;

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
  const add = (kind: Connector['kind'], item: Omit<OperationOption, 'key' | 'label' | 'group' | 'method'> & {method: string | null; label?: string | null}) => {
    const {connectorId, connectorName, name, method} = item;
    operations.set(operationKey(connectorId, name), {
      ...item, key: operationKey(connectorId, name, method), method: method ?? 'Read-only', group: appName(kind) ?? 'Custom',
      label: operationLabel(kind, connectorName, name, item.label), badge: appName(kind) ? item.badge : method ?? 'Read-only',
    });
  };
  for (const connector of catalog?.connectors ?? []) {
    for (const tool of connector.tools) {
      // A tool for the workspace Draft chat alone is never part of a version.
      if (tool.enabled && !tool.changed && tool.audience !== 'draft') add(connector.kind, {
        connectorId: connector.id, connectorName: connector.name, method: tool.method, name: tool.name, label: tool.label,
        badge: tool.audience === 'optional' ? 'Visitors too' : 'Members only',
      });
    }
  }
  for (const item of frozen?.operations ?? []) if (!operations.has(operationKey(item.connectorId, item.name))) add(item.kind, item);
  const web = capabilities.filter(({id}) => active.has(id)).map(({id, name}) => ({
    id, name, group: catalog?.integrations.find((item) => item.id === catalog[id])?.name ?? 'Web tools',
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
    ...tools.operations.map((item) => appName(item.kind) ? `${item.connectorName}: ${item.label ?? item.name}`
      : `${item.connectorName}: ${item.method ? item.method + ' ' : ''}${item.name}`),
  ];
}
