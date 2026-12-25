import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {getStepResponse, type Exchange, type StepResponse} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {pretty, results} from './step-text';

type Step = Exchange['steps'][number];

const WITHHELD = {
  role: 'Only owners and admins can read the service’s own reply.',
  credential: 'The reply contained a credential, so it was not saved.',
};

function Block({children}: {children: string}) {
  return <pre className="rounded-xl bg-background p-4 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{children}</pre>;
}

function Section({title, badge, children}: {title: string; badge?: ReactNode; children: ReactNode}) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-medium">{title}{badge}</h3>
      {children}
    </section>
  );
}

/** The results as rows that open one by one. A single result is already open. */
function Results({rows}: {rows: {source: string; text: string}[]}) {
  return (
    <ul className="-mx-2.5 divide-y divide-border">
      {rows.map((row, index) => (
        <li key={index} className="py-1">
          <details className="group" open={rows.length === 1}>
            <summary className="focus-ring flex cursor-pointer list-none items-center gap-2 rounded-lg px-2.5 py-2.5 text-sm hover:bg-background [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden />
              <span className="min-w-0 wrap-anywhere">{row.source}</span>
            </summary>
            <div className="px-2.5 pt-1 pb-2.5"><Block>{pretty(row.text)}</Block></div>
          </details>
        </li>
      ))}
    </ul>
  );
}

/** What one tool call gave back: a refusing service's own words first, then what the assistant was given. Answers saved
 * before that was kept still have their cited `sources`. */
export function StepResult({step, data, sources}: {step: Step; data: StepResponse; sources?: ReactNode}) {
  const {response, reply} = data;
  const rows = response === null || step.status === 'failed' ? null : results(response);
  return (
    <>
      {reply && (
        <Section title="Service reply" badge={<Badge tone="danger">HTTP {reply.status}</Badge>}>
          {reply.text ? <Block>{pretty(reply.text)}</Block>
            : <p className="text-sm text-muted">{reply.withheld ? WITHHELD[reply.withheld] : 'The service sent an empty reply.'}</p>}
        </Section>
      )}
      <Section title="Given to the assistant">
        {response === null ? <><p className="text-sm text-muted">This answer was saved before AskBase kept tool responses.</p>{sources}</>
          : rows === null ? <Block>{pretty(response)}</Block>
          : rows.length === 0 ? <p className="text-sm text-muted">No new results.</p>
          : <Results rows={rows} />}
      </Section>
    </>
  );
}

/** The body of a tool call's drawer. It loads the response only when the drawer opens. */
export function StepDetails({exchangeId, index, step, sources}: {exchangeId: string; index: number; step: Step; sources?: ReactNode}) {
  const orgId = useOrgId();
  const details = useResource(`visitor-step:${orgId}:${exchangeId}:${index}`,
    (signal) => getStepResponse(orgId, exchangeId, index, signal));
  const failed = step.status === 'failed';
  return (
    <div className="space-y-5">
      <p className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-muted">
        <Badge dot tone={failed ? 'danger' : 'success'}>{failed ? 'Failed' : 'Complete'}</Badge>
        {step.count !== undefined && <span>{pluralize(step.count, 'result')}</span>}
        {step.elapsed !== undefined && <span>{step.elapsed} ms</span>}
      </p>
      {details.loading ? <p role="status" className="text-sm text-muted">Loading response…</p>
        : details.error ? <Alert tone="danger" title="Response unavailable">{details.error}</Alert>
        : details.data ? <StepResult step={step} data={details.data} sources={sources} /> : null}
    </div>
  );
}
