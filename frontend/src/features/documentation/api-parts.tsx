import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {Badge} from '@/ui/badge';
import {Table, TableBody, TableCell, TableFrame, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {CodeBlock, type Sample} from './code-block';

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const METHOD_TONE: Record<Method, string> = {
  GET: 'bg-success/8 text-success ring-success/25',
  POST: 'bg-fg/6 text-fg ring-fg/15',
  PUT: 'bg-warning/9 text-warning ring-warning/25',
  PATCH: 'bg-warning/9 text-warning ring-warning/25',
  DELETE: 'bg-danger/7 text-danger ring-danger/25',
};

export function MethodBadge({method}: {method: Method}) {
  return (
    <span className={cn('inline-flex h-5 items-center rounded-sm px-1.5 font-mono text-2xs font-semibold ring-1 ring-inset', METHOD_TONE[method])}>
      {method}
    </span>
  );
}

/** The method and path of an endpoint, as one bar. Path parameters in braces are dimmed. */
export function EndpointLine({method, path}: {method: Method; path: string}) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-surface-alt px-2.5 py-1.5">
      <MethodBadge method={method} />
      <code className="min-w-0 truncate font-mono text-sm text-fg">
        {path.split(/(\{[^}]+\})/).map((part, index) => part.startsWith('{') ? <span key={index} className="text-muted">{part}</span> : part)}
      </code>
    </div>
  );
}

export interface Param {
  name: string;
  type: string;
  required?: boolean;
  description: ReactNode;
}

/** A list of parameters or fields, one per row: name, type and whether it is required, then what it does.
 * `fields` leaves out Required/Optional, for responses. */
export function ParamTable({title, params, fields}: {title: string; params: Param[]; fields?: boolean}) {
  return (
    <section aria-label={title} className="not-first:mt-5">
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <dl className="divide-y divide-border rounded-lg border border-border">
        {params.map(param => (
          <div key={param.name} className="px-4 py-2.5">
            <dt className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <code className="font-mono text-xs font-semibold text-fg">{param.name}</code>
              <span className="font-mono text-2xs text-muted">{param.type}</span>
              {!fields && (param.required ? <Badge tone="warning">Required</Badge> : <span className="text-2xs text-muted">Optional</span>)}
            </dt>
            <dd className="mt-1 text-sm leading-6 text-fg/85">{param.description}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A plain two-column table for status codes and similar lookups. */
export function LookupTable({label, head, rows}: {label: string; head: [string, string]; rows: [ReactNode, ReactNode][]}) {
  return (
    <TableFrame>
      <Table aria-label={label}>
        <TableHead>
          <tr>
            <TableHeaderCell className="w-[28%]">{head[0]}</TableHeaderCell>
            <TableHeaderCell>{head[1]}</TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {rows.map(([key, value], index) => (
            <TableRow key={index}>
              <TableCell className="align-top font-mono text-xs font-medium">{key}</TableCell>
              <TableCell className="py-2.5 align-top text-sm leading-6 text-fg/85">{value}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}

/** Prose on the left, examples on the right from the xl breakpoint; stacked below it. */
export function Split({aside, children}: {aside?: ReactNode; children: ReactNode}) {
  if (!aside) return <div className="min-w-0 space-y-4">{children}</div>;
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] xl:items-start xl:gap-8">
      <div className="min-w-0 space-y-4">{children}</div>
      <div className="mt-4 min-w-0 space-y-3 xl:sticky xl:top-2 xl:mt-0">{aside}</div>
    </div>
  );
}

/** One endpoint: its bar, a purpose line, then the parameter tables, with the request and response beside them. */
export function Endpoint({method, path, purpose, request, response, responseLabel = 'Response', children}: {
  method: Method;
  path: string;
  purpose: string;
  request: Sample[];
  response: Sample;
  responseLabel?: string;
  children: ReactNode;
}) {
  return (
    <Split aside={<>
      <CodeBlock samples={request} title="Request" />
      <CodeBlock samples={[{...response, label: responseLabel}]} />
    </>}>
      <EndpointLine method={method} path={path} />
      <p>{purpose}</p>
      {children}
    </Split>
  );
}
