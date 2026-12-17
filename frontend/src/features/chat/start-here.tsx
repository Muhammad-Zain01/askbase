import {Link} from 'react-router';
import {useDocuments} from '@/features/documents/documents-context';
import {useIsAdmin, useOrgId} from '@/features/organizations/organization-context';
import {DRAFT, targetLabel, type Target} from '@/features/releases/target';
import {activeCapabilities} from '@/features/tools/web-tools';
import {getTools, type ToolCatalog} from '@/lib/api/tools';
import {useResource} from '@/lib/use-resource';

function draftHint(tools: ToolCatalog | undefined, ready: boolean | undefined) {
  if (!tools) return 'Say hello or ask what this assistant can do.';
  const other = tools.python_tools.some(item => item.enabled)
    || tools.connectors.some(item => item.tools.some(operation => operation.enabled))
    || (tools.web_enabled && activeCapabilities(tools).length > 0);
  if (!tools.knowledge_enabled && !other) return 'All tools are off. You can still chat. Enable a tool to check facts.';
  if (tools.knowledge_enabled && ready) return 'Ask about your indexed knowledge or find out what this assistant can do.';
  if (other) return 'Try an enabled tool or ask what this assistant can do. No files are required.';
  return 'Say hello or ask what this assistant can do.';
}

export function StartHere({target, released}: {target: Target; released?: boolean}) {
  const org = useOrgId();
  const admin = useIsAdmin();
  const {documents, summary, error} = useDocuments();
  const ready = documents && !error ? summary.ready > 0 : undefined;
  const draft = target === DRAFT;
  const {data} = useResource(admin && draft ? org : null, signal => getTools(org, signal));
  const releaseHint = target === 'latest'
    ? 'Ask about the newest release. It can change between questions when a new one is published.'
    : 'Ask about the indexed knowledge saved in this release.';
  return (
    <div className="mx-auto my-auto w-full max-w-sm space-y-2 pb-[15vh] text-center">
      <h2 className="text-base font-medium">Chat with {targetLabel(target)}</h2>
      <p className="text-sm text-muted">{draft ? draftHint(data, ready) : releaseHint}</p>
      {draft && ready === false && <p className="text-xs text-muted">No indexed knowledge yet.</p>}
      {draft && released === false && <p className="text-xs text-muted">No release yet.</p>}
      {draft && (
        <div className="flex justify-center gap-3 text-xs">
          {ready === false && <Link to="/knowledge" className="text-link">Add knowledge</Link>}
          {admin && <Link to="/tools" className="text-link">Manage tools</Link>}
        </div>
      )}
    </div>
  );
}
