import {lazy, Suspense} from 'react';
import {shortUrl} from '@/features/sources/website-url';
import {pluralize} from '@/lib/format';
import {Accordion, AccordionItem} from '@/ui/accordion';

const FormattedText = lazy(() => import('@/features/sources/website-page-content'));

export interface Passage {filename: string; source_title?: string | null; source_url?: string | null; page: number | null; score: number | null; text: string}
export const isPassage = (value: unknown): value is Passage => !!value && typeof value === 'object' && 'filename' in value && 'text' in value;

/** Websites and Markdown files are formatted. The text of a PDF, Word or text file keeps its own lines. */
function PassageText({passage: {filename, source_url: url, text}}: {passage: Passage}) {
  const plain = <p className="break-words whitespace-pre-wrap">{text}</p>;
  if (!/\.(md|markdown)$/i.test(filename)) return plain;
  return <Suspense fallback={plain}><FormattedText compact markdown={text} url={url ?? ''} /></Suspense>;
}

/** What a search of the knowledge found, best match first. The first passage is open and the rest open one by one. */
export function PassageResults({passages}: {passages: Passage[]}) {
  return (
    <>
      <p role="status" className="font-medium">{passages.length ? pluralize(passages.length, 'passage') : 'No passages found.'}</p>
      {passages.length > 0 && (
        <Accordion aria-label="Passages">
          {passages.map((passage, index) => {
            const address = passage.source_url ? shortUrl(passage.source_url) : null;
            const title = passage.source_title || address || passage.filename;
            const detail = [address === title ? null : address, passage.page ? `Page ${passage.page}` : null].filter(Boolean).join(' · ');
            return (
              <AccordionItem key={index} open={index === 0} title={title} detail={detail} aside={passage.score === null ? null : `Score ${passage.score.toFixed(2)}`}>
                <div className="rounded-xl bg-background p-4 text-sm leading-relaxed"><PassageText passage={passage} /></div>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}
    </>
  );
}
