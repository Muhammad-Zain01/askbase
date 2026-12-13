import {useState} from 'react';
import {LoaderCircle, RotateCw} from 'lucide-react';
import {useJobs} from '@/features/jobs/jobs-context';
import {errorMessage} from '@/lib/api';
import {retryBackgroundJob} from '@/lib/api/jobs';
import {getWebsiteDiscovery, type WebsiteInput} from '@/lib/api/sources';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {useOrgId} from '@/features/organizations/organization-context';

export function WebsitePagePicker({input, finding, discoveryError, onFind, onSelection}: {
  input: WebsiteInput;
  finding?: boolean;
  discoveryError?: string;
  onFind: () => void;
  onSelection: (urls: string[]) => void;
}) {
  const orgId = useOrgId();
  const id = input.discovery_id;
  const selected = input.selected_urls ?? [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const {reload: reloadJobs} = useJobs();
  const resource = useResource(id ?? null, (signal) => getWebsiteDiscovery(orgId, id!, signal), (data) =>
    id && (!data || data.status === 'queued' || data.status === 'running') ? 1500 : null,
  );
  const discovery = resource.data;
  const active = finding || busy || resource.loading || discovery?.status === 'queued' || discovery?.status === 'running';
  const issue = discoveryError || error || resource.error || discovery?.error;

  const retry = async () => {
    if (!id || discovery?.status !== 'failed') {
      if (id && resource.error) resource.reload();
      else onFind();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await retryBackgroundJob(orgId, id);
      if (result.status === 'failed') setError(result.error ?? 'Could not queue discovery.');
      resource.reload();
      reloadJobs();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {active ? (
        <p className="flex items-center gap-2 text-xs text-muted" role="status">
          <LoaderCircle className="size-3.5 text-muted motion-safe:animate-spin" aria-hidden />
          {discovery?.status === 'queued' ? 'Discovery queued' : 'Finding page URLs'}
          {discovery?.found ? ` · ${pluralize(discovery.found, 'page')} found` : null}
        </p>
      ) : null}
      {issue ? (
        <Alert tone="danger" action={<Button variant="outline" size="xs" loading={busy} disabled={finding} onClick={() => void retry()}>
          {busy ? null : <RotateCw aria-hidden />} Retry
        </Button>}>{issue}</Alert>
      ) : null}
      {discovery?.status === 'completed' ? (
        <fieldset disabled={finding} className="min-w-0 space-y-2">
          <legend className="sr-only">Pages to scrape</legend>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <span className="text-xs tabular-nums text-muted">{selected.length} of {discovery.urls.length} selected</span>
            <Button variant="ghost" size="xs" onClick={() => onSelection(selected.length === discovery.urls.length ? [] : discovery.urls)}>
              {selected.length === discovery.urls.length ? 'Clear selection' : 'Select all'}
            </Button>
          </div>
          <div className="max-h-56 overflow-y-auto rounded-md border border-border bg-surface">
            {discovery.urls.map((url) => (
              <label key={url} className="flex min-h-8 cursor-pointer items-start gap-2 border-b border-border px-2.5 py-1.5 last:border-b-0 hover:bg-fg/[0.025]">
                <input
                  type="checkbox"
                  checked={selected.includes(url)}
                  onChange={(event) => onSelection(event.target.checked ? [...selected, url] : selected.filter((item) => item !== url))}
                  className="focus-ring mt-px size-3.5 shrink-0 rounded-sm accent-primary"
                />
                <span className="break-all font-mono text-xs">{url}</span>
              </label>
            ))}
          </div>
          {discovery.truncated ? <p className="text-xs text-muted">The discovery limit was reached. Increase it to look for more pages.</p> : null}
        </fieldset>
      ) : null}
    </div>
  );
}
