import type {EvalResult} from '@/lib/api/evaluations';
import {Sheet, SheetContent} from '@/ui/sheet';
import {ResultDetails} from './result-details';

/** A question's result opens here, beside the table, so the report stays in view. */
export function ResultDrawer({result, onClose}: {result: EvalResult | null; onClose: () => void}) {
  return (
    <Sheet open={result !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {result ? (
        <SheetContent title="Question result" description={<span className="font-mono">{result.case_id}</span>} className="w-[min(40rem,calc(100%-1rem))]" bodyClassName="p-0">
          <ResultDetails result={result} />
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
