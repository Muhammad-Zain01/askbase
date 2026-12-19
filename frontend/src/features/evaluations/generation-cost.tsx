import type {ProviderId} from '@/lib/api/setup';
import {pluralize} from '@/lib/format';

const NAMES: Record<ProviderId, string> = {openai: 'OpenAI', openrouter: 'OpenRouter', anthropic: 'Anthropic', gemini: 'Gemini'};

const PRICING: Record<ProviderId, string> = {
  openrouter: 'https://openrouter.ai/models',
  openai: 'https://developers.openai.com/api/docs/pricing',
  anthropic: 'https://platform.claude.com/docs/en/about-claude/pricing',
  gemini: 'https://ai.google.dev/gemini-api/docs/pricing',
};

export function GenerationCost({provider, count, passages}: {provider?: ProviderId; count: number | null; passages: number}) {
  return (
    <p className="text-xs text-muted">
      {count && <>Requesting {pluralize(count, 'question')} from {pluralize(passages, 'passage')}. </>}
      Writing questions and checking the evidence can each use paid model calls. Longer documents, more questions and retries can cost more.
      Start small and review the results before requesting more.{' '}
      {provider && <a className="text-link" href={PRICING[provider]} target="_blank" rel="noreferrer">Check {NAMES[provider]} pricing</a>}
    </p>
  );
}
