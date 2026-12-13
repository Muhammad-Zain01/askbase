import {Check, Copy} from 'lucide-react';
import {useId, useState} from 'react';
import {cn} from '@/lib/cn';
import {Button} from '@/ui/button';
import {toast} from '@/ui/toast';
import {tokenize, type Language, type TokenKind} from './highlight';

export interface Sample {
  /** The tab label and, with one sample, the strip label: "cURL", "Python", "Response". */
  label: string;
  language: Language;
  code: string;
}

// Tints are mixed with the page background so they stay readable when the theme inverts the panel.
const mix = (token: string, share: number) => `text-[color-mix(in_srgb,var(--${token})_${share}%,var(--background))]`;
const TINT: Record<TokenKind, string> = {
  keyword: cn(mix('primary', 60), 'font-medium'),
  string: mix('success', 62),
  number: mix('warning', 70),
  property: 'text-background',
  comment: 'text-background/45 italic',
};

/**
 * A dark code panel: a header strip with the label (or language tabs when several samples exist) and a copy
 * button, then the highlighted code. Switching a tab changes only the code shown.
 */
export function CodeBlock({samples, title}: {samples: Sample[]; title?: string}) {
  const id = useId();
  const [index, setIndex] = useState(0);
  const [copied, setCopied] = useState(false);
  const sample = samples[index] ?? samples[0]!;
  const tabbed = samples.length > 1;

  async function copy() {
    try {
      await navigator.clipboard.writeText(sample.code);
      setCopied(true);
      toast('Copied');
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Select the example and copy it manually.');
    }
  }

  return (
    <figure className="min-w-0 overflow-hidden rounded-lg border border-border bg-fg text-background">
      <figcaption className="flex h-9 items-center gap-3 border-b border-background/15 pr-1.5 pl-3 text-xs">
        {tabbed ? (
          <div role="tablist" aria-label={title ?? 'Language'} className="flex h-full min-w-0 gap-3 overflow-x-auto"
            onKeyDown={event => {
              const move = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
              if (!move) return;
              event.preventDefault();
              const next = (index + move + samples.length) % samples.length;
              setIndex(next);
              (event.currentTarget.children[next] as HTMLElement | undefined)?.focus();
            }}>
            {samples.map((item, position) => (
              <button key={item.label} type="button" role="tab" id={`${id}-${position}`} aria-selected={position === index}
                aria-controls={`${id}-panel`} tabIndex={position === index ? 0 : -1} onClick={() => setIndex(position)}
                className={cn('focus-ring -mb-px h-full shrink-0 border-b-2 px-0.5 font-medium transition-colors',
                  position === index ? 'border-background text-background' : 'border-transparent text-background/55 hover:text-background')}>
                {item.label}
              </button>
            ))}
          </div>
        ) : <span className="truncate font-mono text-background/65">{title ?? sample.label}</span>}
        <Button size="xs" variant="ghost" className="ml-auto text-background/70 hover:bg-background/10 hover:text-background" onClick={copy}
          aria-label={`Copy ${sample.label} example`}>
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? 'Copied' : 'Copy'}
        </Button>
      </figcaption>
      <pre id={`${id}-panel`} role={tabbed ? 'tabpanel' : undefined} aria-labelledby={tabbed ? `${id}-${index}` : undefined} tabIndex={0}
        className="focus-ring max-h-[28rem] overflow-auto px-3 py-2.5 font-mono text-xs leading-5">
        <code>
          {tokenize(sample.code, sample.language).map((token, position) =>
            token.kind ? <span key={position} className={TINT[token.kind]}>{token.text}</span> : token.text)}
        </code>
      </pre>
    </figure>
  );
}
