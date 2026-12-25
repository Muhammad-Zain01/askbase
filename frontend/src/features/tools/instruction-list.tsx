import type {Connector} from '@/lib/api/tools';
import {Tile, TileHeader, TileList, TileRow} from '@/ui/tile';
import {ModelInstructions} from './model-instructions';

/** The guidance for the model, one line for each tool of an app. */
export function InstructionList({tools, connector, info, reload}: {
  tools: {name: string; label: string; description: string; saved?: string}[];
  connector?: Connector;
  info: string;
  reload: () => void;
}) {
  return (
    <Tile>
      <TileHeader title="When to use each tool" info={info} />
      <TileList>
        {tools.map(({name, label, description, saved}) => (
          <TileRow key={name}>
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{label}</p>
              {saved && <p className="truncate text-xs text-muted">{saved}</p>}
            </div>
            <ModelInstructions short connector={connector} name={name} label={label} saved={saved} description={description} reload={reload} />
          </TileRow>
        ))}
      </TileList>
    </Tile>
  );
}
