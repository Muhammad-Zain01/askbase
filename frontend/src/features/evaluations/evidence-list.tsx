import {useState} from 'react';
import {CircleAlert, CircleCheck} from 'lucide-react';
import type {Evidence, Passage} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {checkEvidence, passageLabel} from './case-review';

const CLAMP_AFTER = 280;

/** A quote that shows its first lines, with a toggle for the rest. Generated quotes are often a whole passage long. */
function Quote({text}: {text: string}) {
  const [open, setOpen] = useState(false);
  const long = text.length > CLAMP_AFTER;
  return (
    <div>
      <blockquote className={`whitespace-pre-wrap text-xs leading-relaxed ${long && !open ? 'line-clamp-3' : ''}`}>
        {text || <span className="text-muted">Empty quote</span>}
      </blockquote>
      {long ? (
        <Button variant="link" size="xs" className="mt-0.5" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Show less' : 'Show full quote'}
        </Button>
      ) : null}
    </div>
  );
}

/** The quotes a question rests on, each marked as found in the document or not. */
export function EvidenceList({evidence, passages, onView}: {evidence: Evidence[]; passages: Passage[]; onView: (passage: Passage, quote: string) => void}) {
  return (
    <ul className="space-y-2">
      {evidence.map((item, index) => {
        const check = checkEvidence(item, passages);
        return (
          <li key={index} className="rounded-md border border-border bg-surface">
            <div className="p-2.5">
              <Quote text={item.text} />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-surface-alt px-2.5 py-1.5 text-xs">
              {check.state === 'verified' ? (
                <>
                  <span className="inline-flex items-center gap-1 text-success">
                    <CircleCheck className="size-3.5" aria-hidden />
                    Found in the document · {passageLabel(check.passage)}
                  </span>
                  {item.relevance ? (
                    <Badge tone={item.relevance === 2 ? 'success' : 'neutral'}>{item.relevance === 2 ? 'Directly relevant' : 'Partially relevant'}</Badge>
                  ) : null}
                  <Button variant="link" size="xs" className="ml-auto" onClick={() => onView(check.passage, item.text)}>
                    See in context
                  </Button>
                </>
              ) : (
                <span className="inline-flex items-center gap-1 text-danger">
                  <CircleAlert className="size-3.5" aria-hidden />
                  {check.state === 'empty' ? 'Empty quote' : 'Not found in the document'}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
