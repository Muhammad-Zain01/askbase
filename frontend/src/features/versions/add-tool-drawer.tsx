import {Plus} from 'lucide-react';
import {useState, type ReactNode} from 'react';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {SearchInput} from '@/ui/search-input';
import {Sheet, SheetClose, SheetContent, SheetTrigger} from '@/ui/sheet';
import {ToolSource} from './tool-source';
import {choices, type ToolOptions, type ToolSelection} from './version-tools';

interface Props {
  options: ToolOptions;
  tools: ToolSelection;
  disabled?: boolean;
  /** Where the list comes from. */
  description: ReactNode;
  onChange: (tools: ToolSelection) => void;
}

/** The button that opens the tools a version does not have yet, under the app they come from. Several are added in one go. */
export function AddTool({disabled, ...props}: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild><Button type="button" size="sm" variant="outline" disabled={disabled}><Plus aria-hidden /> Add tool</Button></SheetTrigger>
      {open && <Drawer {...props} close={() => setOpen(false)} />}
    </Sheet>
  );
}

function Drawer({options, tools, description, onChange, close}: Props & {close: () => void}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const left = choices(options, tools).filter(({on}) => !on);
  const shown = left.filter(({label, group}) => `${group} ${label}`.toLowerCase().includes(query.trim().toLowerCase()));

  function add() {
    onChange(picked.reduce((selection, key) => choices(options, selection).find((item) => item.key === key)?.toggle(true) ?? selection, tools));
    close();
  }

  return (
    <SheetContent title="Add tools" description={description} footer={
      <>
        <SheetClose asChild><Button type="button" variant="outline">Cancel</Button></SheetClose>
        <Button type="button" disabled={!picked.length} onClick={add}>{picked.length > 1 ? `Add ${picked.length} tools` : 'Add tool'}</Button>
      </>
    }>
      <div className="space-y-6">
        {left.length > 9 && <SearchInput label="Search tools" value={query} onChange={setQuery} />}
        {!shown.length && <p role="status" className="text-sm text-muted">{left.length ? 'No matching tools' : 'Every tool that is on is already added'}</p>}
        {[...new Set(shown.map(({group}) => group))].map((group) => {
          const items = shown.filter((item) => item.group === group);
          return (
            <section key={group} aria-label={group} className="space-y-2.5">
              <div className="flex items-center gap-3">
                <ToolSource group={group} />
                <div>
                  <h3 className="text-sm font-semibold">{group}</h3>
                  {items.some(({badge}) => badge === 'Members only') && <p className="text-2xs text-muted">Signed-in members only, unless marked</p>}
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {items.map(({key, label, badge}) => (
                  <label key={key} className="flex min-w-0 cursor-pointer items-center gap-2.5 rounded-lg bg-background px-3 py-2.5 text-sm transition-colors hover:bg-primary/8 has-data-[state=checked]:bg-primary/12">
                    <Checkbox checked={picked.includes(key)} onCheckedChange={(on) => setPicked((keys) => on === true ? [...keys, key] : keys.filter((item) => item !== key))} />
                    <span className="min-w-0 flex-1 font-medium wrap-anywhere">{label}</span>
                    {badge && badge !== 'Members only' && <span className="shrink-0 text-2xs text-muted">{badge}</span>}
                  </label>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </SheetContent>
  );
}
