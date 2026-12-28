import {useState} from 'react';
import {Link} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, type Channel} from '@/lib/api';
import type {ToolCatalog} from '@/lib/api/tools';
import {updateVersionTools, type Version} from '@/lib/api/versions';
import {pluralize} from '@/lib/format';
import type {Resource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Tile, TileFooter, TileHeader} from '@/ui/tile';
import {toast} from '@/ui/toast';
import {AddTool} from './add-tool-drawer';
import {ChosenTools} from './version-tool-choices';
import {frozenSelection, sameSelection, toolChoice, toolOptions, toolSummary, type ToolSelection} from './version-tools';

const INFO = 'What published answers on this version may use. Evaluations read the knowledge only.';

/** The version's tools as members see them: a list, with nothing to change. */
export function VersionToolList({version}: {version: Version}) {
  const names = toolSummary(version.tools);
  return (
    <Tile>
      <TileHeader title="Tools" info={INFO} />
      <div className="flex flex-wrap gap-1.5 text-sm">
        {names.length ? names.map((name) => <Badge key={name} tone="neutral">{name}</Badge>) : <span className="text-muted">No tools</span>}
      </div>
    </Tile>
  );
}

/** The version's own tools. Saving changes this version, and the channels on it use the new choice from their next answer. */
export function VersionToolsCard({version, catalog, channels, onSaved}: {
  version: Version;
  catalog: Resource<ToolCatalog>;
  channels?: Channel[];
  onSaved: () => void;
}) {
  const orgId = useOrgId();
  const [base, setBase] = useState(version);
  const [tools, setTools] = useState(() => frozenSelection(version));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = toolOptions(catalog.data, base);
  const saved = frozenSelection(base);
  const live = channels?.filter((channel) => channel.enabled && channel.version === version.number) ?? [];
  const change = (next: ToolSelection) => { setError(''); setTools(next); };

  async function save() {
    setBusy(true);
    setError('');
    try {
      const updated = await updateVersionTools(orgId, base, toolChoice(tools, options));
      setBase(updated);
      setTools(frozenSelection(updated));
      toast.success('Tools saved');
      onSaved();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Tile>
      <TileHeader title="Tools" info={INFO} actions={
        <AddTool options={options} tools={tools} disabled={!catalog.data || busy} onChange={change}
          description={<>To see more here, turn them on in <Link to="/tools" className="text-link">Tools</Link>.</>} />
      } />
      {catalog.error && !catalog.data ? (
        <Alert tone="danger" title="Could not load your tools" className="mb-4" action={<Button size="sm" variant="outline" onClick={catalog.reload}>Try again</Button>}>{catalog.error}</Alert>
      ) : null}
      <ChosenTools options={options} tools={tools} defaultLimit={catalog.data?.web_call_limit} disabled={!catalog.data || busy} onChange={change} />
      {error && <Alert tone="danger" className="mt-4">{error}</Alert>}
      {!sameSelection(tools, saved) && (
        <TileFooter>
          {live.length > 0 && (
            <p className="mr-auto min-w-0 text-xs text-muted wrap-anywhere max-sm:basis-full">
              Changes answers on {live.length === 1 ? live[0]?.name : pluralize(live.length, 'channel')}
            </p>
          )}
          <Button variant="ghost" disabled={busy} onClick={() => change(saved)}>Discard</Button>
          <Button loading={busy} onClick={() => void save()}>Save</Button>
        </TileFooter>
      )}
    </Tile>
  );
}
