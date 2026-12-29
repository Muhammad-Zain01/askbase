import {isValidElement, type ReactNode} from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {cn} from '@/lib/cn';

/** A card on a website is saved as one link: its bold title run together with its text, as in `[**Title**Text](/page)`. */
const isCard = (children: ReactNode) => Array.isArray(children) && isValidElement(children[0]) && children[0].type === 'strong'
  && typeof children[1] === 'string' && /^\S/.test(children[1]);

/** Saved website text or other Markdown, formatted. `url` is where its links start from. `compact` keeps headings at the size of the text. */
export default function WebsitePageContent({markdown, url, compact = false}: {markdown: string; url: string; compact?: boolean}) {
  return (
    <article
      className={cn(
        'space-y-4 break-words text-sm leading-relaxed',
        '[&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold',
        compact ? 'space-y-3' : '[&_h1]:text-xl [&_h2]:text-lg [&_h3]:text-base',
        '[&_ul]:list-disc [&_ol]:list-decimal [&_:is(ul,ol)]:pl-5 [&_li]:my-1',
        '[&_a]:text-primary [&_a]:underline [&_a]:decoration-primary/30 [&_a]:underline-offset-2 hover:[&_a]:decoration-primary [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3',
        '[&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-background [&_pre]:p-4 [&_code]:text-xs',
        '[&_table]:border-collapse [&_:is(th,td)]:border [&_:is(th,td)]:border-border [&_:is(th,td)]:p-2',
      )}
    >
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={['img']}
        urlTransform={(value) => {
          try {
            const target = new URL(value, url);
            return target.protocol === 'https:' || target.protocol === 'http:' ? target.href : '';
          } catch {
            return '';
          }
        }}
        components={{
          a: ({href, children}) => {
            const card = isCard(children) ? 'my-1.5 block [&>strong]:block' : undefined;
            return href ? (
              <a href={href} target="_blank" rel="noreferrer" className={card}>
                {children}
              </a>
            ) : (
              <span className={card}>{children}</span>
            );
          },
          table: ({children}) => (
            <div className="overflow-x-auto">
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {markdown}
      </Markdown>
    </article>
  );
}
