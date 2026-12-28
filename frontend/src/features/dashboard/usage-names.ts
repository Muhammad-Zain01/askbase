const OPERATIONS: Record<string, string> = {
  answer: 'Answering', embed_query: 'Embedding questions', embed_document: 'Embedding documents',
  embed_generation: 'Embedding test data', generate: 'Generating questions', review: 'Reviewing questions',
  judge: 'Checking answers', vector_search: 'Knowledge searches', vector_write: 'Index writes',
  extract: 'Text extraction', api_get: 'API reads', api_write: 'API writes',
  discover: 'Data tool searches', inspect: 'Data tool details', run: 'Data tool runs',
};

/** Where the work came from. The ledger keeps the kind of channel only, never a channel's name. */
const CHANNELS: Record<string, string> = {
  draft: 'Draft chat', version: 'Version chat', hosted: 'Web chat', widget: 'Widget', response_api: 'API',
  evaluation: 'Evaluations', generation: 'Question generation', ingestion: 'File indexing', reindex: 'Reindexing',
  import: 'Website import', probe: 'Connection tests', publication: 'Publishing', slack: 'Slack', gmail: 'Gmail',
  telegram: 'Telegram', vapi: 'Vapi', whatsapp: 'WhatsApp',
};

/** A ledger label in words. Models and providers keep their own names. */
export function usageName(group: 'operations' | 'channels' | 'providers' | 'models', label: string) {
  if (group === 'models') return label;
  const text = (group === 'operations' ? OPERATIONS : group === 'channels' ? CHANNELS : {})[label] ?? label.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
