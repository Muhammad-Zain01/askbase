/** JSON laid out over lines. Anything else, including JSON that was cut, stays as it is, and so does JSON with a number
 * too long for the browser to repeat exactly. */
export function pretty(text: string): string {
  if (/\d{16}/.test(text)) return text;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? JSON.stringify(value, null, 2) : text;
  } catch {
    return text;
  }
}

/** The results in what the assistant was given, or null when it was given a message. */
export function results(response: string): {source: string; text: string}[] | null {
  try {
    const rows: unknown = JSON.parse(response);
    if (!Array.isArray(rows)) return null;
    return rows.map((row: {source?: unknown; text?: unknown}) => {
      if (typeof row?.source !== 'string' || typeof row.text !== 'string') throw new TypeError();
      return {source: row.source, text: row.text};
    });
  } catch {
    return null;
  }
}
