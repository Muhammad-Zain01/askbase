import {Link, useLocation, useParams} from 'react-router';
import {ConnectionSection, CredentialsSection, OperationsSection, PreviewSection} from '@/features/tools/connector-sections';
import {ToolNotFound, ToolPage} from '@/features/tools/tool-page';
import type {Connector} from '@/lib/api/tools';
import {PageHeader} from '../shell/page-header';

const isPreview = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * `/tools/custom-api/:id` and `/tools/mcp/:id`: one connection, its operations and its connection. The connection comes
 * from the organization's own catalog and must be of the kind in the address, so any other id is "not found".
 */
export function ConnectorPage({kind}: {kind: Connector['kind']}) {
  const {id = ''} = useParams();
  const state: unknown = useLocation().state;
  const preview = state && typeof state === 'object' && 'preview' in state && isPreview(state.preview) ? state.preview : null;
  return (
    <ToolPage>
      {(catalog, reload) => {
        const item = catalog.connectors.find((connector) => connector.id === id && connector.kind === kind);
        if (!item) return <ToolNotFound />;
        return (
          <>
            <PageHeader title={item.name} description={kind === 'mcp' ? 'MCP server' : 'Custom API'} />
            {preview && <PreviewSection preview={preview} />}
            <OperationsSection item={item} reload={reload} />
            <CredentialsSection key={item.id} item={item} reload={reload} />
            <ConnectionSection item={item} reload={reload} />
            <p className="text-xs text-muted">Switch operations on for Draft chat here or in <Link to="/tools" className="text-link">Tools</Link>. A version uses an operation only if you choose it when you publish or save it.</p>
          </>
        );
      }}
    </ToolPage>
  );
}
