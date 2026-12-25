import {X} from 'lucide-react';
import {Button} from '@/ui/button';
import {Field} from '@/ui/input';
import {Select} from '@/ui/select';
import {ToolSource} from './tool-source';
import {choices, type ToolOptions, type ToolSelection} from './version-tools';

/** The tools chosen for a version, each with a way to take it out, and the web call limit while a web tool is chosen. */
export function ChosenTools({options, tools, defaultLimit, disabled, onChange}: {
  options: ToolOptions;
  tools: ToolSelection;
  defaultLimit: number | undefined;
  disabled?: boolean;
  onChange: (tools: ToolSelection) => void;
}) {
  const chosen = choices(options, tools).filter(({on}) => on);
  return (
    <div className="@container space-y-4">
      {chosen.length ? (
        <ul aria-label="Chosen tools" className="grid gap-2 @md:grid-cols-2 @4xl:grid-cols-3">
          {chosen.map(({key, label, group, badge, toggle}) => (
            <li key={key} className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-surface py-2 pr-1.5 pl-2.5">
              <ToolSource group={group} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium wrap-anywhere">{label}</p>
                <p className="text-2xs text-muted">{badge ? `${group} · ${badge}` : group}</p>
              </div>
              <Button variant="ghost" size="icon-sm" disabled={disabled} aria-label={'Remove ' + label} onClick={() => onChange(toggle(false))}><X aria-hidden /></Button>
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted">No tools</p>}
      {tools.web.length > 0 && (
        <div className="max-w-60"><Field label="Web calls per turn">{(props) => <Select {...props} disabled={disabled} value={String(tools.webCallLimit ?? defaultLimit ?? 3)}
          options={[1, 2, 3, 4].map((value) => ({value: String(value), label: String(value)}))}
          onValueChange={(value) => onChange({...tools, webCallLimit: Number(value)})} />}</Field></div>
      )}
    </div>
  );
}
