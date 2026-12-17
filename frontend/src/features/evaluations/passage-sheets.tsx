import {Plus} from 'lucide-react';
import type {Passage} from '@/lib/api/evaluations';
import {Button} from '@/ui/button';
import {Sheet, SheetContent} from '@/ui/sheet';
import {passageLabel, splitAtQuote} from './case-review';

/** One saved passage of the document, with the quote a question relies on highlighted. */
export function PassageViewSheet({view, onClose}: {view: {passage: Passage; quote: string} | null; onClose: () => void}) {
  return (
    <Sheet open={view !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {view ? (
        <SheetContent title={passageLabel(view.passage)} description="The saved text this question was checked against.">
          <PassageText text={view.passage.text} quote={view.quote} />
        </SheetContent>
      ) : null}
    </Sheet>
  );
}

function PassageText({text, quote}: {text: string; quote: string}) {
  const {before, match, after} = splitAtQuote(text, quote);
  return (
    <p className="whitespace-pre-wrap break-words rounded-md border border-border bg-surface-alt px-3 py-2.5 text-sm leading-relaxed">
      {before}
      {match ? <mark className="rounded-sm bg-primary/20 px-0.5 text-fg">{match}</mark> : null}
      {after}
    </p>
  );
}

/** Every saved passage of the document, so a quote can be taken from the real text instead of typed. */
export function PassagePickerSheet({open, passages, onPick, onClose}: {open: boolean; passages: Passage[]; onPick: (passage: Passage) => void; onClose: () => void}) {
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <SheetContent
        title="Add a quote from the document"
        description="Choose a passage to use as a supporting quote. You can trim it afterwards: a shorter quote stays valid as long as it is still in the text."
        className="w-[min(34rem,calc(100%-1rem))]"
      >
        <ul className="space-y-2">
          {passages.map((passage) => (
            <li key={`${passage.chunk}`} className="rounded-md border border-border p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted">{passageLabel(passage)}</p>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    onPick(passage);
                    onClose();
                  }}
                >
                  <Plus aria-hidden />
                  Use as quote
                </Button>
              </div>
              <p className="line-clamp-6 whitespace-pre-wrap text-xs leading-relaxed">{passage.text}</p>
            </li>
          ))}
          {!passages.length ? <li className="text-sm text-muted">The saved document text is not available for this question set.</li> : null}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
