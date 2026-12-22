import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * A model's answer with its formatting (paragraphs, lists, bold). Images are never loaded: an answer must not make the
 * browser call another server by itself.
 */
export function AnswerText({content}: {content: string}) {
  return (
    <div className="answer-text">
      <Markdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={['img']}
        components={{
          a: ({href, children}) => (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          ),
        }}
      >
        {content}
      </Markdown>
    </div>
  );
}
