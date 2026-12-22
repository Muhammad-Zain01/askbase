import {ToolCall} from '@/features/chat/tool-activity';
import type {Exchange} from '@/lib/api';
import {ExchangeSources} from './exchange-sources';

const sourcesOf = (exchange: Exchange, step: number) => exchange.sources.flatMap((source, index) => (source.step === step ? [index] : []));

/** The tool calls behind an answer, in the order they ran, each with the cited sources it found. */
export function ExchangeSteps({exchange}: {exchange: Exchange}) {
  if (!exchange.steps.length) return null;
  return (
    <ol aria-label="Tool calls" className="my-2 space-y-1">
      {exchange.steps.map((step, index) => (
        <li key={index} className="flex gap-2">
          <span aria-hidden className="py-1 text-xs tabular-nums text-muted">{index + 1}</span>
          <div className="min-w-0">
            <ToolCall item={step} />
            <ExchangeSources exchange={exchange} indexes={sourcesOf(exchange, index)} className="mb-1.5 mt-0.5 pl-5.5" />
          </div>
        </li>
      ))}
    </ol>
  );
}
