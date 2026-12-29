import type {KeyPermission} from '@/lib/api';

/** How each permission of an MCP key is called, and what it opens. */
export const PERMISSION_LABELS: Record<KeyPermission, {label: string; detail: string}> = {
  'dashboard.read': {label: 'Activity', detail: 'Counts and ratings'},
  'knowledge.read': {label: 'Knowledge', detail: 'Sources and search'},
  'assistant.read': {label: 'Assistant', detail: 'Setup and channels'},
  'evaluations.read': {label: 'Evaluations', detail: 'Questions and reports'},
  'usage.read': {label: 'Spend', detail: 'Model costs'},
  'conversations.read': {label: 'Conversations', detail: 'What visitors wrote'},
  'knowledge.write': {label: 'Add knowledge', detail: 'Websites and text'},
  'assistant.write': {label: 'Edit instructions', detail: 'Draft only'},
  'evaluations.run': {label: 'Test answers', detail: 'Up to 10 runs a day'},
  'versions.publish': {label: 'Publish', detail: 'Live at once'},
  'channels.manage': {label: 'Manage channels', detail: 'Live at once'},
  'knowledge.delete': {label: 'Remove knowledge', detail: 'No undo'},
};

export const PERMISSION_ORDER = Object.keys(PERMISSION_LABELS) as KeyPermission[];
const reads = (name: KeyPermission) => name.endsWith('.read');
export const PERMISSION_GROUPS = [
  {title: 'Can read', names: PERMISSION_ORDER.filter(reads)},
  {title: 'Can change', names: PERMISSION_ORDER.filter((name) => !reads(name))},
];

/** What a new key starts with. Spend, visitor conversations and removing are ticked only by the person, one by one or with Select all. */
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

/** What a key may do, in a few words: its starting point, everything, or how much of it. */
export const accessLabel = (chosen: KeyPermission[]) => {
  const start = startingPoint(chosen);
  if (start) return STARTING_POINTS[start].label;
  return chosen.length === PERMISSION_ORDER.length ? 'Full access' : `${chosen.length} of ${PERMISSION_ORDER.length} permissions`;
};
