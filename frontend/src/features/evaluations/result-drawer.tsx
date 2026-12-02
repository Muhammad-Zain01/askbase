import type {EvalResult} from '@/lib/api/evaluations';
import {Sheet, SheetContent} from '@/ui/sheet';
import {ResultDetails} from './result-details';

/** A question's result opens here, beside the table, so the report stays in view. */
export function ResultDrawer({result, onClose}: {result: EvalResult | null; onClose: () => void}) {
  return (
    <Sheet open={result !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {result ? (
        <SheetContent title="Question result" description="What was asked, what the assistant answered, and how it scored." className="w-[min(40rem,calc(100%-1rem))]">
          <ResultDetails result={result} />
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
