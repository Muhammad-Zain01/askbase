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
        <Button variant="ghost" size="sm"><ClipboardList aria-hidden />{exchange.evaluationQuestionId ? 'Test added' : 'Use as a test'}</Button>
      </SheetTrigger>
      <SheetContent title="Use as a test">
        <PromoteForm exchange={exchange} onDone={onPromoted} />
      </SheetContent>
    </Sheet>
  );
}
