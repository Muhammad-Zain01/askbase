import type {Connector} from '@/lib/api/tools';

/** The address of each tool's own page. */
export const KNOWLEDGE_PATH = '/tools/knowledge-retrieval';

/** An integrated app's page: its tools, limits, test and model instructions. */
export const appPath = (app: string) => `/tools/apps/${encodeURIComponent(app)}`;

/** A Custom API's page. */
export const connectorPath = (connector: Pick<Connector, 'id'>) =>
  `/tools/custom-api/${encodeURIComponent(connector.id)}`;
