import {ClipboardList} from 'lucide-react';
import {useState} from 'react';
import type {Exchange} from '@/lib/api';
import {Button} from '@/ui/button';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {PromoteForm} from './promote-form';

export function ExchangeActions({exchange, onPromoted}: {exchange: Exchange; onPromoted: () => void}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="sm"><ClipboardList aria-hidden />{exchange.promotedCaseId ? 'Test added' : 'Use as a test'}</Button>
      </SheetTrigger>
      <SheetContent title="Use as a test" description="Review the source and decide what the assistant should have done. You can approve the test later in Questions.">
        <PromoteForm exchange={exchange} onDone={onPromoted} />
      </SheetContent>
    </Sheet>
  );
}
