import {ArrowRight, Globe, Play, RotateCw} from 'lucide-react';
import {Link} from 'react-router';
import {Select} from '@/ui/select';
import {appPath} from '@/features/tools/tool-path';
import {appTools, capabilities, testInput} from '@/features/tools/web-tools';
import {usesQuery, type WebTool, type Integration} from '@/lib/api/tools';
import {formatDateTime, formatElapsed} from '@/lib/format';
import {useNow} from '@/lib/use-now';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';

export type TestState =
  | {status: 'previous' | 'idle' | 'success'}
  | {status: 'testing'; started: number}
  | {status: 'failed'; message: string};

export function Elapsed({started}: {started: number}) {
  const now = useNow(true);
  return <span aria-hidden className="text-xs tabular-nums text-muted">{formatElapsed(now - started)}</span>;
}

function TestFeedback({item, state, capability, onLeave}: {onLeave: () => void; capability: WebTool; item: Integration; state: TestState}) {
  const reader = capability === 'scraper';
  const name = capabilities.find((option) => option.id === capability)?.name;
  const tools = (
    <Link to={appPath(item.id)} onClick={onLeave} className="inline-flex items-center gap-1 text-xs text-link">
      Choose its tools <ArrowRight className="size-3" aria-hidden />
    </Link>
  );
  switch (state.status) {
    case 'testing':
      return (
        <Alert title={`Testing ${item.name}`} action={<Elapsed started={state.started} />}>
          {reader ? 'Checking whether the integration can read this page and return Markdown.' : `Checking whether ${name} returns usable sources.`}
        </Alert>
      );
    case 'success':
      return (
        <Alert tone="success" title={reader ? 'Connection verified' : `${name} passed`}>
          <p className="mb-1">{reader ? `${item.name} read the test page and returned Markdown.` : `${item.name} returned usable sources. This test does not change tool permissions.`}</p>
          {(reader || item.verified) && tools}
        </Alert>
      );
    case 'failed':
      return <Alert tone="danger" title={`${item.name} connection test failed`}>{state.message}</Alert>;
    case 'previous':
      return item.tested_at && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge dot tone={item.verified ? 'success' : 'danger'}>{item.verified ? 'Page reading verified' : 'Last test failed'}</Badge>
          <time dateTime={item.tested_at} className="mr-auto text-xs tabular-nums text-muted">{formatDateTime(item.tested_at)}</time>
          {item.verified && tools}
        </div>
      );
    case 'idle':
      return null;
  }
}

export function ConnectionTest({item, edited, state, url, onChange, onTest, capability, onSelect, onLeave}: {
  /** The app's page may be the one under the drawer, so following its link closes the drawer. */
  onLeave: () => void;
  capability: WebTool;
  onSelect: (value: WebTool) => void;
  item: Integration;
  edited: boolean;
  state: TestState;
  url: string;
  onChange: (value: string) => void;
  onTest: () => void;
}) {
  const testing = state.status === 'testing';
  const failed = state.status === 'failed';
  const query = usesQuery(capability);
  const page = item.restrict_websites ? 'a public page on an allowed site' : 'a public HTTPS page';

  return (
    <section aria-label="Connection test" className="space-y-3 border-y border-border py-4">
      <Field label="Test capability" hint={!item.verified ? 'Test Page reading to verify this connection before activating it.' : undefined}>
        {(props) => <Select {...props} disabled={testing || edited} value={capability}
          options={appTools(item).map(({id, name}) => ({value: id, label: name}))}
          onValueChange={(value) => onSelect(value as WebTool)} />}
      </Field>
      <Field label={query ? testInput(capability).label : 'Test page'} hint={edited ? 'Save your changes before testing the connection.' : `Use ${query ? 'public search terms' : page}. Each test may use credits.`}>
        {(props) => (
          <div className="flex flex-col gap-2 min-[440px]:flex-row">
            <Input
              {...props}
              leading={<Globe aria-hidden />}
              className="min-w-0 min-[440px]:flex-1"
              type={query ? 'text' : 'url'}
              disabled={testing}
              placeholder={query ? testInput(capability).placeholder : 'https://example.org'}
              value={url}
              onChange={(event) => onChange(event.target.value)}
            />
            <Button
              variant="outline"
              className="min-w-36 aria-busy:opacity-100 motion-reduce:[&_svg]:animate-none"
              loading={testing}
              disabled={edited || !url.trim()}
              onClick={onTest}
            >
              {testing ? 'Testing…' : failed ? <><RotateCw aria-hidden /> Try again</> : <><Play aria-hidden /> Test connection</>}
            </Button>
          </div>
        )}
      </Field>
      {!edited && <TestFeedback capability={capability} item={item} state={state} onLeave={onLeave} />}
    </section>
  );
}
