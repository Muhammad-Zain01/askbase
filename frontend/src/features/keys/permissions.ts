import type {KeyPermission} from '@/lib/api';

/** How each permission of an agent's key is called, and what it opens. */
export const PERMISSION_LABELS: Record<KeyPermission, {label: string; detail: string}> = {
  'dashboard.read': {label: 'Activity', detail: 'Conversation counts, unanswered questions and ratings'},
  'knowledge.read': {label: 'Knowledge', detail: 'Sources, indexing jobs and searching the Draft'},
  'assistant.read': {label: 'Assistant', detail: 'Instructions, versions and channels'},
  'evaluations.read': {label: 'Evaluations', detail: 'Test questions and reports'},
  'usage.read': {label: 'Spend', detail: 'Model costs'},
  'conversations.read': {label: 'Conversations', detail: 'What visitors wrote. It goes to the company that runs your agent’s model.'},
  'knowledge.write': {label: 'Add knowledge', detail: 'Add websites and text to the Draft'},
  'assistant.write': {label: 'Edit instructions', detail: 'Change the Draft’s instructions'},
  'evaluations.run': {label: 'Test answers', detail: 'Suggest test questions and start up to 10 evaluations a day'},
  'versions.publish': {label: 'Publish', detail: 'Publish the Draft. Visitors get it at once.'},
  'channels.manage': {label: 'Manage channels', detail: 'Switch channels on or off, choose their version and instructions'},
  'knowledge.delete': {label: 'Remove knowledge', detail: 'Remove sources from the Draft'},
};

export const PERMISSION_ORDER = Object.keys(PERMISSION_LABELS) as KeyPermission[];
const reads = (name: KeyPermission) => name.endsWith('.read');
export const PERMISSION_GROUPS = [
  {title: 'What it may read', names: PERMISSION_ORDER.filter(reads)},
  {title: 'What it may change', names: PERMISSION_ORDER.filter((name) => !reads(name))},
];

/** What a new key starts with. Spend, visitor conversations and removing are never ticked for the person. */
export const READ_ONLY: KeyPermission[] = ['dashboard.read', 'knowledge.read', 'assistant.read', 'evaluations.read'];
const EDITOR: KeyPermission[] = [...READ_ONLY, 'knowledge.write', 'assistant.write', 'evaluations.run'];
export const STARTING_POINTS = {
  reader: {label: 'Read only', permissions: READ_ONLY},
  editor: {label: 'Editor', permissions: EDITOR},
  publisher: {label: 'Publisher', permissions: [...EDITOR, 'versions.publish', 'channels.manage'] as KeyPermission[]},
};
export type StartingPoint = keyof typeof STARTING_POINTS;

/** The starting point with exactly these permissions, if there is one. */
export const startingPoint = (chosen: KeyPermission[]) => (Object.keys(STARTING_POINTS) as StartingPoint[]).find((name) => {
  const {permissions} = STARTING_POINTS[name];
  return permissions.length === chosen.length && permissions.every((item) => chosen.includes(item));
});

/** True when a text by a visitor could lead the agent to change what the public sees. */
export const visitorsCanSteer = (chosen: KeyPermission[]) =>
  chosen.includes('conversations.read') && (chosen.includes('versions.publish') || chosen.includes('channels.manage'));
