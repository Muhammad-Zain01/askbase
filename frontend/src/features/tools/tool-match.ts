/** Whether a tool's texts hold every word of the search, in any order. An empty search matches everything. */
export function toolMatches(query: string, ...texts: (string | null | undefined)[]): boolean {
  const text = texts.join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
