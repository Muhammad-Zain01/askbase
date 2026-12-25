import {Link, useLocation, useParams} from 'react-router';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {ConnectorEditor} from '@/features/tools/connector-editor';
import {ConnectionSection, OperationsSection, PreviewSection} from '@/features/tools/connector-sections';
import {ConnectorTest} from '@/features/tools/connector-test';
import {ToolNotFound, ToolPage} from '@/features/tools/tool-page';
import type {Connector} from '@/lib/api/tools';
import {PageHeader} from '../shell/page-header';

// A reply shared with * may be a list.
const isPreview = (value: unknown): value is object => !!value && typeof value === 'object';

const SECTIONS = [
  {value: 'test', label: 'Test'}, {value: 'details', label: 'Details'}, {value: 'request', label: 'Request'},
  {value: 'parameters', label: 'Parameters'}, {value: 'response', label: 'Response'}, {value: 'json', label: 'JSON'},
];

/**
 * `/tools/custom-api/:id`: one connection, its operations and its connection. The connection comes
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
            <PageHeader title={item.name} description="Custom API" />
            {preview && <PreviewSection preview={preview} />}
            <OperationsSection item={item} reload={reload} />
            <SettingsTabs id="connector" label="Tool sections" items={SECTIONS}>
              {(section) => (
                <>
                  <div hidden={section !== 'test'}><ConnectorTest key={item.revision} item={item} /></div>
                  <ConnectorEditor key={item.revision} item={item} reload={reload} section={section} />
                  {section === 'details' && <ConnectionSection item={item} />}
                </>
              )}
            </SettingsTabs>
            <p className="px-1 text-xs text-muted">Switch operations on for Draft chat here or in <Link to="/tools" className="text-link">Tools</Link>. A version uses an operation only if you choose it when you publish or save it.</p>
          </>
        );
      }}
    </ToolPage>
  );
}
