// Filters live in the address (?document=…&status=approved&question=…), so a reload, the back button and a copied link
// all show the same thing. An empty value removes its part.
import type {QuestionFilters} from '@/lib/api/evaluations';

const STATUSES = ['pending', 'approved', 'rejected'] as const;
export const PAGE_SIZE = 100;
export const MAX_ROWS = 500;

/** The address after changing some parts. An empty value (or undefined) removes that part. */
export function withParams(current: URLSearchParams, patch: Record<string, string | undefined>): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const [name, value] of Object.entries(patch)) {
    if (value) next.set(name, value);
    else next.delete(name);
  }
  return next;
}

/** The Questions table's filters. An unknown status is ignored; `rows` is how many to load (100 at a time, up to 500). */
export function parseQuestionFilters(params: URLSearchParams): QuestionFilters {
  const status = params.get('status');
  const rows = Number(params.get('rows'));
  return {
    documentId: params.get('document') ?? '',
    status: STATUSES.find((candidate) => candidate === status) ?? '',
    search: params.get('search') ?? '',
    limit: Number.isInteger(rows) && rows > 0 ? Math.min(rows, MAX_ROWS) : PAGE_SIZE,
  };
}
