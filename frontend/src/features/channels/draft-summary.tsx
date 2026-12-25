import {useState} from 'react';
import {Link} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {VersionDialog} from '@/features/versions/version-dialog';
import {activeCapabilities} from '@/features/tools/web-tools';
import type {Assistant, Channel} from '@/lib/api';
import {getTools, type ToolCatalog} from '@/lib/api/tools';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {InfoTip} from '@/ui/info-tip';
import {TileFooter} from '@/ui/tile';
import {Skeleton} from '@/ui/skeleton';

function ToolSummary({catalog}: {catalog: ToolCatalog}) {
  const web = activeCapabilities(catalog);
  const operations = [...catalog.python_tools, ...catalog.connectors.flatMap(item => item.tools)];
  const enabled = operations.filter(operation => operation.enabled).length;
  return (
    <p className="text-xs text-muted">
      Knowledge {catalog.knowledge_enabled ? 'on' : 'off'} · Web {web.length === 0 ? 'unassigned' : 'on'}
      {' · '}{pluralize(enabled, 'other operation')} enabled
    </p>
  );
}

/** Only saved settings determine a turn or version. Edits stay in the independent form below. */
export function DraftSummary({saved, channels, disabled, onPublished}: {
  saved: Assistant;
  channels?: Channel[];
  disabled: boolean;
  onPublished: () => void;
}) {
  const org = useOrgId();
  const tools = useResource(org, signal => getTools(org, signal));
  const [publishing, setPublishing] = useState(false);

  return (
    <>
      <section aria-label="Next Draft turn" className="rounded-xl bg-background p-4">
        <div className="mb-3 flex items-center gap-1">
          <h3 className="text-base font-semibold tracking-tight">Next Draft turn</h3>
          <InfoTip label="Next Draft turn">Draft chat uses these saved settings until you save changes below.</InfoTip>
        </div>
        <div className="space-y-2 text-sm">
          <p className="break-words">
            <span className="font-mono">{saved.effectiveChatModel}</span>
            {' · '}{saved.chatModel ? 'Assistant override' : 'Organization default'}
            {' · '}{pluralize(saved.topK, 'passage')} per search
          </p>
          {saved.instructions ? (
            <details>
              <summary className="focus-ring w-fit cursor-pointer rounded-sm text-xs">Saved instructions</summary>
              <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{saved.instructions}</p>
            </details>
          ) : <p className="text-xs text-muted">No additional instructions</p>}
          {tools.loading && <Skeleton role="status" aria-label="Loading Draft tools" className="h-4 w-40" />}
          {tools.data && <ToolSummary catalog={tools.data} />}
          {tools.error && (
            <Alert tone="danger" action={<Button variant="outline" size="sm" onClick={tools.reload}>Try again</Button>}>
              Could not load Draft tools. {tools.error}
            </Alert>
          )}
          <div className="flex flex-wrap gap-3 text-xs">
            <Link className="text-link" to="/tools">Tools</Link>
            <Link className="text-link" to="/knowledge">Knowledge</Link>
            <Link className="text-link" to="/settings#provider">Model settings</Link>
          </div>
        </div>
        <TileFooter className="justify-between">
          <Link to="/versions" className="text-xs text-link">
            Versions
          </Link>
          <Button variant="outline" size="sm" disabled={disabled} onClick={() => setPublishing(true)}>Publish saved draft</Button>
        </TileFooter>
      </section>
      {publishing && (
        <VersionDialog tools={tools} assistant={saved} channels={channels} action={{kind: 'publish'}} onClose={() => setPublishing(false)}
          onSuccess={version => { if (version) onPublished(); }} />
      )}
    </>
  );
}
