import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {testKnowledge, testWebTool, type Integration, type ToolCatalog, type WebTool} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {capabilities, testInput} from './web-tools';

interface Passage {filename: string; page: number | null; score: number | null; text: string}
const isPassage = (value: unknown): value is Passage => !!value && typeof value === 'object' && 'filename' in value && 'text' in value;

/** One run at a time, keeping the last result or the safe error message. */
function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{results: unknown}>();
  async function run(action: () => Promise<{results?: unknown}>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      setResult({results: (await action()).results});
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }
  return {busy, error, result, run};
}

const Raw = ({value}: {value: unknown}) => <pre className="max-h-96 overflow-auto rounded-md bg-surface-alt p-3 font-mono text-xs whitespace-pre-wrap">{JSON.stringify(value, null, 2)}</pre>;

/** The passages the assistant would get for a question, from the Draft knowledge. */
export function KnowledgeTest() {
  const org = useOrgId();
  const {busy, error, result, run} = useRun();
  const passages = Array.isArray(result?.results) ? result.results.filter(isPassage) : [];
  return (
    <Card>
      <section aria-label="Test">
        <CardHeader title="Test retrieval" description="Search your Draft knowledge and see the passages the assistant would get." />
        <form className="space-y-4 p-(--pad) text-sm" onSubmit={(event) => {
          event.preventDefault();
          const query = String(new FormData(event.currentTarget).get('query') ?? '').trim();
          void run(() => testKnowledge(org, query));
        }}>
          <Field label="Question"><Input name="query" required maxLength={1000} placeholder="What services do you offer?" /></Field>
          <Button type="submit" variant="outline" loading={busy}>Search</Button>
          {error && <Alert tone="danger">{error}</Alert>}
        </form>
        {result && (
          <div className="space-y-3 border-t border-border p-(--pad) text-sm">
            <p role="status" className="font-medium">{passages.length ? passages.length + ' passages' : 'No passages found.'}</p>
            {passages.map((passage, index) => (
              <div key={index} className="space-y-1 border-t border-border pt-3 first-of-type:border-0 first-of-type:pt-0">
                <p className="text-xs text-muted tabular-nums">{passage.filename}{passage.page ? ' · page ' + passage.page : ''}{passage.score != null ? ' · score ' + passage.score.toFixed(3) : ''}</p>
                <p className="text-xs break-words whitespace-pre-wrap">{passage.text}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </Card>
  );
}

const usesAddress = (tool: WebTool) => ['scraper', 'map_site', 'crawl_site'].includes(tool);

/** Runs one web tool of an app and shows what came back. Testing neither saves nor switches anything. */
export function WebTest({catalog, item}: {catalog: ToolCatalog; item: Integration}) {
  const org = useOrgId();
  const [chosen, setChosen] = useState<WebTool>();
  const {busy, error, result, run} = useRun();
  // The server runs only the tools this app serves now, so a tool that was moved or turned off is not offered.
  const active = capabilities.filter(({id}) => catalog[id] === item.id);
  const capability = (active.find(({id}) => id === chosen) ?? active[0])?.id;
  return (
    <Card>
      <section aria-label="Test">
        <CardHeader title="Test a tool" description={`Each run uses your ${item.name} credits.`} />
        {!capability ? <p className="p-(--pad) text-sm text-muted">Turn on one of its tools first.</p> : (
          <form className="space-y-4 p-(--pad) text-sm" onSubmit={(event) => {
            event.preventDefault();
            const value = String(new FormData(event.currentTarget).get('value') ?? '').trim();
            void run(() => testWebTool(org, item.id, capability, value));
          }}>
            <Field label="Tool">{(props) => <Select {...props} value={capability} options={active.map(({id, name}) => ({value: id, label: name}))}
              onValueChange={(value) => setChosen(capabilities.find(({id}) => id === value)?.id)} />}</Field>
            <Field label={usesAddress(capability) ? 'Page address' : testInput(capability).label}>
              <Input key={capability} name="value" type={usesAddress(capability) ? 'url' : 'text'} required minLength={2} maxLength={1000} placeholder={usesAddress(capability) ? 'https://example.org' : testInput(capability).placeholder} />
            </Field>
            <Button type="submit" variant="outline" loading={busy}>Run test</Button>
            {error && <Alert tone="danger">{error}</Alert>}
          </form>
        )}
        {result && <div className="border-t border-border p-(--pad)"><Raw value={result.results} /></div>}
      </section>
    </Card>
  );
}
