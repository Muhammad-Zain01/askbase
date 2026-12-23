import type {Connector} from '@/lib/api/tools';

const tool = (name: string, label: string, group: string, method: 'GET' | 'POST'): Connector['tools'][number] => ({
  name, label, group, method, description: label + ' in the CRM', model_name: 'twenty_' + name, enabled: method === 'GET', changed: false,
  audience: name === 'create_person' ? 'optional' : 'workspace', visitors: name === 'create_person',
  parameters: {type: 'object', properties: {query: {type: 'string', description: 'A name or email address.'}}, required: []},
});

/** A connected Twenty with four of its tools. Used by tests only. */
export const twentyConnector: Connector = {
  id: 'crm', kind: 'twenty', name: 'Twenty', url: 'https://crm.example.org', revision: 'r1', fields: [], headers: ['Authorization'], query: [], body: [],
  tools: [tool('find_people', 'Find people', 'People', 'GET'), tool('create_person', 'Create a person', 'People', 'POST'),
    tool('find_tasks', 'Find tasks', 'Tasks', 'GET'), tool('create_task', 'Create a task', 'Tasks', 'POST')],
};

/** A connected Monid with its one switch. Used by tests only. */
export const monidConnector: Connector = {
  id: 'data', kind: 'monid', name: 'Monid', url: 'https://api.monid.ai', revision: 'r1', fields: [], headers: ['Authorization'], query: [], body: [],
  tools: [{name: 'research', label: 'Monid tools', group: 'Data tools', method: 'POST', model_name: 'monid_research', enabled: true, changed: false,
    audience: 'draft', visitors: false, description: 'Finds the right data tool for a question, reads its fields and runs it.', parameters: {}}],
};
