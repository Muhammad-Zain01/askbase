import {CalendarDays, Rocket, Sparkles, TextQuote} from 'lucide-react';
import {formatDateTime} from '@/lib/format';
import type {Version} from '@/lib/api/versions';
import {FactGrid, FactTile} from '@/ui/tile';

/** The newest version at a glance. */
export function LatestSummary({version}: {version: Version}) {
  const {chatModel} = version.settings;
  return (
    <FactGrid aria-label="Latest version">
      <FactTile lead icon={<Rocket />} label="Latest version">
        <span className="line-clamp-2 wrap-anywhere" title={version.name}>{version.name} <span className="font-medium opacity-60">#{version.number}</span></span>
      </FactTile>
      <FactTile icon={<TextQuote />} label="Passages">{version.passageCount.toLocaleString('en-US')}</FactTile>
      <FactTile icon={<Sparkles />} label="Chat model"><span className="line-clamp-2 text-base wrap-anywhere" title={chatModel}>{chatModel}</span></FactTile>
      <FactTile icon={<CalendarDays />} label="Published"><span className="text-base">{formatDateTime(version.createdAt)}</span></FactTile>
    </FactGrid>
  );
}
