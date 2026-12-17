import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type {Citation} from '@/lib/api';
import {splitCitationMarkers} from './conversation';

const CITE = '#cite-';

/**
 * A model's answer with its formatting (paragraphs, lists, bold). Each [n] marker that matches a cited passage becomes
 * a button that opens it. Images are never loaded: an answer must not make the browser call another server by itself.
 */
export function AnswerText({content, citations = [], onOpen}: {content: string; citations?: Citation[]; onOpen?: (citation: Citation) => void}) {
  const source = splitCitationMarkers(content, citations)
    .map((part) => (typeof part === 'string' ? part : `[${part.id}](${CITE}${part.id})`))
    .join('');
  return (
    <div className="answer-text">
      <Markdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={['img']}
        components={{
          a: ({href, children}) => {
            const citation = href?.startsWith(CITE) ? citations.find((item) => item.id === Number(href.slice(CITE.length))) : undefined;
            if (!citation) {
              return (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              );
            }
            return (
              <button
                type="button"
                onClick={() => onOpen?.(citation)}
                aria-label={`Open source ${citation.id}: ${citation.filename}`}
                className="focus-ring mx-0.5 inline-flex h-5 min-w-5 -translate-y-px items-center justify-center rounded-sm border border-border bg-surface px-1 align-middle font-mono text-2xs text-muted transition-colors hover:border-primary/40 hover:text-primary"
              >
                {citation.id}
              </button>
            );
          },
        }}
      >
        {source}
      </Markdown>
    </div>
  );
}
