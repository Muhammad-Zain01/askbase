import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {cn} from '@/lib/cn';

export default function WebsitePageContent({markdown, url}: {markdown: string; url: string}) {
  return (
    <article
      className={cn(
        'space-y-4 break-words text-sm leading-relaxed',
        '[&_h1]:text-xl [&_h2]:text-lg [&_h3]:text-base [&_:is(h1,h2,h3,h4,h5,h6)]:font-semibold',
        '[&_ul]:list-disc [&_ol]:list-decimal [&_:is(ul,ol)]:pl-5 [&_li]:my-1',
        '[&_a]:text-primary [&_a]:underline [&_a]:decoration-primary/30 [&_a]:underline-offset-2 hover:[&_a]:decoration-primary [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3',
        '[&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-surface-alt [&_pre]:p-3 [&_code]:text-xs',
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
          a: ({href, children}) =>
            href ? (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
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
