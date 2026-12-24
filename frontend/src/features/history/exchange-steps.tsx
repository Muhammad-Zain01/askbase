import {ToolCall} from '@/features/chat/tool-activity';
import {toolLabel} from '@/features/chat/tool-label';
import type {Exchange} from '@/lib/api';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {ExchangeSources} from './exchange-sources';
import {StepDetails} from './step-response';

const sourcesOf = (exchange: Exchange, step: number) => exchange.sources.flatMap((source, index) => (source.step === step ? [index] : []));

/** The tool calls behind an answer, in the order they ran. A call opens what it gave back, so its results stay out of the transcript. */
export function ExchangeSteps({exchange}: {exchange: Exchange}) {
  if (!exchange.steps.length) return null;
  return (
    <ol aria-label="Tool calls" className="my-2 space-y-1">
      {exchange.steps.map((step, index) => {
        const label = toolLabel(step);
        const {provider} = step.input;
        return (
          <li key={index} className="flex gap-2">
            <span aria-hidden className="py-1 text-xs tabular-nums text-muted">{index + 1}</span>
            <div className="min-w-0 flex-1">
              <Sheet>
                <SheetTrigger className="focus-ring -mx-1.5 block max-w-full cursor-pointer rounded-md px-1.5 text-left transition-colors hover:bg-primary/5">
                  <ToolCall item={step} />
                </SheetTrigger>
                <SheetContent title={label} description={provider && provider !== label ? provider : 'Tool call'}>
                  <StepDetails exchangeId={exchange.id} index={index} step={step}
                    sources={<ExchangeSources exchange={exchange} indexes={sourcesOf(exchange, index)} className="mt-0" />} />
                </SheetContent>
              </Sheet>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
