// Filters live in the address (?status=approved&question=…), so a reload, the back button and a copied link all show
// the same thing.
import type {QuestionFilters} from '@/lib/api/evaluations';

const STATUSES = ['pending', 'approved'] as const;

/** The address after changing some parts. An empty value (or undefined) removes that part. */
export function withParams(current: URLSearchParams, patch: Record<string, string | undefined>): URLSearchParams {
  const next = new URLSearchParams(current);
  for (const [name, value] of Object.entries(patch)) {
    if (value) next.set(name, value);
    else next.delete(name);
  }
  return next;
}

/** The Questions table's filters. An unknown status is ignored. */
export function parseQuestionFilters(params: URLSearchParams): QuestionFilters {
  return {
    status: STATUSES.find((candidate) => candidate === params.get('status')) ?? '',
    search: params.get('search') ?? '',
  };
}
