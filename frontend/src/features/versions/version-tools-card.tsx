import {useState} from 'react';
import {Link} from 'react-router';
import type {ToolCatalog} from '@/lib/api/tools';
import type {Version} from '@/lib/api/versions';
import type {Resource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardContent, CardFooter, CardHeader} from '@/ui/card';
import {versionLabel} from './target';
import {ToolChoices} from './version-tool-choices';
import {frozenSelection, sameSelection, toolOptions, toolSummary, type ToolSelection} from './version-tools';

const INFO = 'What published answers on this version may use. Evaluations read the knowledge only.';

/** The version's tools as members see them: a list, with nothing to change. */
export function VersionToolList({version}: {version: Version}) {
  const names = toolSummary(version.tools);
  return (
    <Card>
      <CardHeader title="Tools" info={INFO} />
      <CardContent className="flex flex-wrap gap-1.5 text-sm">
        {names.length ? names.map((name) => <Badge key={name} tone="neutral">{name}</Badge>) : <span className="text-muted">No tools</span>}
      </CardContent>
    </Card>
  );
}

/** The version's tools as checkboxes. A version never changes, so a different choice is saved as a new version. */
export function VersionToolsCard({version, catalog, onSave}: {
  version: Version;
  catalog: Resource<ToolCatalog>;
  onSave: (tools: ToolSelection) => void;
}) {
  const saved = frozenSelection(version);
  const [tools, setTools] = useState(saved);
  const changed = !sameSelection(tools, saved);
  return (
    <Card>
      <CardHeader title="Tools" info={INFO} description={<>To add one that is missing, turn it on in <Link to="/tools" className="focus-ring text-link rounded-sm">Tools</Link> first.</>} />
      <CardContent className="space-y-4">
        {catalog.error && !catalog.data ? (
          <Alert tone="danger" title="Could not load your tools" action={<Button size="sm" variant="outline" onClick={catalog.reload}>Try again</Button>}>{catalog.error}</Alert>
        ) : null}
        <ToolChoices options={toolOptions(catalog.data, version)} tools={tools} defaultLimit={catalog.data?.web_call_limit} disabled={!catalog.data} onChange={setTools}
          className="grid items-start gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3" />
      </CardContent>
      <CardFooter className="flex-wrap justify-between gap-y-3">
        <p className="min-w-0 text-xs text-muted">{changed ? <>Your changes go into a new version. {versionLabel(version)} stays as it is.</> : 'Select or clear a tool to make a new version with that choice.'}</p>
        <div className="flex shrink-0 gap-2">
          {changed && <Button variant="ghost" onClick={() => setTools(saved)}>Discard</Button>}
          <Button disabled={!changed} onClick={() => onSave(tools)}>Save as new version</Button>
        </div>
      </CardFooter>
    </Card>
  );
}
