import {useState} from 'react';
import {CircleAlert, CircleCheck} from 'lucide-react';
import type {Evidence, Passage} from '@/lib/api/evaluations';
import {Button} from '@/ui/button';
import {checkEvidence, passageLabel} from './case-review';

const CLAMP_AFTER = 320;

/** A quote that shows its first lines, with a toggle for the rest. Generated quotes are often a whole passage long. */
function Quote({text}: {text: string}) {
  const [open, setOpen] = useState(false);
  const long = text.length > CLAMP_AFTER;
  return (
    <div>
      <blockquote className={`whitespace-pre-wrap border-l-2 border-primary/40 pl-3 text-xs leading-relaxed ${long && !open ? 'line-clamp-4' : ''}`}>
        {text || <span className="text-muted">Empty quote</span>}
      </blockquote>
      {long ? (
        <Button variant="link" size="xs" className="mt-1" aria-expanded={open} onClick={() => setOpen(!open)}>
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
          <li key={index} className="rounded-md border border-border bg-surface-alt/40 p-3">
            <Quote text={item.text} />
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {check.state === 'verified' ? (
                <>
                  <span className="inline-flex items-center gap-1 text-success">
                    <CircleCheck className="size-3.5" aria-hidden />
                    Found in the document · {passageLabel(check.passage)}
                  </span>
                  <Button variant="link" size="xs" onClick={() => onView(check.passage, item.text)}>
                    See in context
                  </Button>
                  {item.relevance ? <span className="text-muted">{item.relevance === 2 ? 'Directly relevant' : 'Partially relevant'}</span> : null}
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
