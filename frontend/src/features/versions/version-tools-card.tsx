import {useState} from 'react';
import {Link} from 'react-router';
import type {ToolCatalog} from '@/lib/api/tools';
import type {Version} from '@/lib/api/versions';
import type {Resource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Tile, TileFooter, TileHeader} from '@/ui/tile';
import {AddTool} from './add-tool-drawer';
import {versionLabel} from './target';
import {ChosenTools} from './version-tool-choices';
import {frozenSelection, sameSelection, toolOptions, toolSummary, type ToolSelection} from './version-tools';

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

/** The version's own tools. A version never changes, so a different choice is saved as a new version. */
export function VersionToolsCard({version, catalog, onSave}: {
  version: Version;
  catalog: Resource<ToolCatalog>;
  onSave: (tools: ToolSelection) => void;
}) {
  const saved = frozenSelection(version);
  const [tools, setTools] = useState(saved);
  const options = toolOptions(catalog.data, version);
  const changed = !sameSelection(tools, saved);
  return (
    <Tile>
      <TileHeader title="Tools" info={INFO} actions={
        <AddTool options={options} tools={tools} disabled={!catalog.data} onChange={setTools}
          description={<>To see more here, turn them on in <Link to="/tools" className="text-link">Tools</Link>.</>} />
      } />
      {catalog.error && !catalog.data ? (
        <Alert tone="danger" title="Could not load your tools" className="mb-4" action={<Button size="sm" variant="outline" onClick={catalog.reload}>Try again</Button>}>{catalog.error}</Alert>
      ) : null}
      <ChosenTools options={options} tools={tools} defaultLimit={catalog.data?.web_call_limit} disabled={!catalog.data} onChange={setTools} />
      {changed && (
        <TileFooter>
          <p className="mr-auto min-w-0 text-xs text-muted max-sm:basis-full">{versionLabel(version)} stays as it is</p>
          <Button variant="ghost" onClick={() => setTools(saved)}>Discard</Button>
          <Button onClick={() => onSave(tools)}>Save as new version</Button>
        </TileFooter>
      )}
    </Tile>
  );
}
