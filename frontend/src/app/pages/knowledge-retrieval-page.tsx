import {Link} from 'react-router';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {KnowledgeTest} from '@/features/tools/built-in-tests';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {switchTool} from '@/lib/api/tools';
import {ModelInstructions} from '@/features/tools/model-instructions';
import {ToolPage} from '@/features/tools/tool-page';
import {useState} from 'react';
import {Alert} from '@/ui/alert';
import {Card, CardHeader} from '@/ui/card';
import {Switch} from '@/ui/switch';
import {PageHeader} from '../shell/page-header';

/** `/tools/knowledge-retrieval`: the built-in tool that searches the indexed knowledge. */
export function KnowledgeRetrievalPage() {
  const org = useOrgId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <ToolPage>
      {(catalog, reload) => (
        <>
          <PageHeader title="Knowledge retrieval" info="Retrieval searches your documents for passages related to a question. The assistant can cite these passages in its reply." />
          <SettingsTabs id="knowledge" label="Tool sections" items={[{value: 'test', label: 'Test'}, {value: 'settings', label: 'Settings'}]}>
            {(section) => (
              <>
                <div hidden={section !== 'test'}><KnowledgeTest /></div>
                <div hidden={section !== 'settings'} className="space-y-6">
                  <Card>
                    <section aria-label="Draft chat">
                      <CardHeader title="Draft chat" info="Turn this off to test the assistant without its documents. The index and your sources stay as they are." />
                      <div className="space-y-3 p-(--pad)">
                        <label className="flex items-center gap-3 text-sm font-medium">
                          <Switch checked={catalog.knowledge_enabled} disabled={busy} aria-label="Knowledge retrieval in draft chat"
                            onClick={() => {
                              setBusy(true);
                              setError('');
                              switchTool(org, 'knowledge', !catalog.knowledge_enabled)
                                .catch((caught: unknown) => setError(errorMessage(caught)))
                                .finally(() => { setBusy(false); reload(); });
                            }} />
                          {catalog.knowledge_enabled ? 'On' : 'Off'}
                        </label>
                        <p className="text-xs text-muted">The model decides when to search and supplies a standalone query. Evaluations keep the standard retrieval instructions.</p>
                        <ModelInstructions name="knowledge" label="Knowledge retrieval" saved={catalog.instructions?.knowledge}
                          description={catalog.descriptions?.knowledge ?? 'Search the indexed passages.'} reload={reload} />
                        {error && <Alert tone="danger">{error}</Alert>}
                      </div>
                    </section>
                  </Card>
                  <Card>
                    <section aria-label="Published answers">
                      <CardHeader title="Published answers" />
                      <div className="space-y-2 p-(--pad) text-sm text-muted">
                        <p>Each version chooses its own tools when it is published or saved. Knowledge is on by default and evaluations always use it.</p>
                        <p>Passages per search, instructions and the answer model are in <Link to="/channels#answers" className="text-link">Answer settings</Link>.</p>
                      </div>
                    </section>
                  </Card>
                </div>
              </>
            )}
          </SettingsTabs>
        </>
      )}
    </ToolPage>
  );
}
