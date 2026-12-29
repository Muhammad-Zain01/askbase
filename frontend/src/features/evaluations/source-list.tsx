import type {Source} from '@/lib/api/evaluations';
import {Section} from './section';

/** The quotes a good answer comes from. */
export function SourceList({sources}: {sources: Source[]}) {
  return (
    <Section title="Sources">
      <ul className="space-y-2">
        {sources.map((source, index) => (
          <li key={index} className="rounded-xl bg-background px-4 py-3">
            <p className="text-xs text-muted">{source.filename}{source.page !== null ? ` · page ${source.page}` : ''}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm">{source.quote}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
