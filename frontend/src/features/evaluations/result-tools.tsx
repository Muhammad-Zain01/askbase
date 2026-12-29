import type {Result, ToolUse} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {MODE} from './labels';
import {Section} from './section';

const written = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

/** Every call the agent made, with what it filled in and whether anything was really sent. */
export function ToolsUsed({tools}: {tools: ToolUse[]}) {
  if (!tools.length) return null;
  return (
    <Section title="Tools used">
      <ul className="space-y-2">
        {tools.map((tool, index) => (
          <li key={index} className="rounded-xl bg-background px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-auto font-medium">{tool.label}</span>
              {tool.ok ? null : <Badge tone="warning">Did not work</Badge>}
              <Badge tone="outline">{MODE[tool.mode]}</Badge>
            </div>
            {Object.keys(tool.sent).length ? (
              <p className="mt-1 text-xs text-muted wrap-anywhere">{Object.entries(tool.sent).map(([name, value]) => `${name}: ${written(value)}`).join(' · ')}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** What the question expects the tool to send, beside what it sent. */
export function ExpectedDetails({label, details}: {label: string; details: Result['tool_check']['details']}) {
  if (!details.length) return null;
  return (
    <Section title={`Details for ${label}`}>
      <Table>
        <TableHead>
          <tr><TableHeaderCell>Detail</TableHeaderCell><TableHeaderCell>Expected</TableHeaderCell><TableHeaderCell>Sent</TableHeaderCell></tr>
        </TableHead>
        <TableBody>
          {details.map((detail) => (
            <TableRow key={detail.label}>
              <TableCell>{detail.label}</TableCell>
              <TableCell className="wrap-anywhere whitespace-normal">{detail.expected}</TableCell>
              <TableCell className="wrap-anywhere whitespace-normal">
                {detail.ok ? detail.sent : <span className="font-medium text-danger">{detail.sent ?? '—'}</span>}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}
