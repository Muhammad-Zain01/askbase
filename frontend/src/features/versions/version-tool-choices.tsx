import type {ReactNode} from 'react';
import {Badge} from '@/ui/badge';
import {Checkbox} from '@/ui/checkbox';
import {Field} from '@/ui/input';
import {Select} from '@/ui/select';
import type {ToolOptions, ToolSelection} from './version-tools';

/** One checkbox for every tool a version can answer with, under the app it comes from, and the web call limit while a web tool is chosen. */
export function ToolChoices({options, tools, defaultLimit, disabled, className, onChange}: {
  options: ToolOptions;
  tools: ToolSelection;
  defaultLimit: number | undefined;
  disabled?: boolean;
  className?: string;
  onChange: (tools: ToolSelection) => void;
}) {
  const toggle = <K extends 'web' | 'operations'>(key: K, item: string, on: boolean) =>
    onChange({...tools, [key]: on ? [...tools[key], item] : tools[key].filter((value) => value !== item)});
  return (
    <div className="space-y-5">
      <ToolGroup title="Built-in" className={className}>
        <ToolRow label="Knowledge" detail="Search the indexed passages." disabled={disabled} checked={tools.knowledge} onChange={(knowledge) => onChange({...tools, knowledge})} />
      </ToolGroup>
      {[...new Set(options.web.map(({group}) => group))].map((title) => (
        <ToolGroup key={title} title={title} className={className}>
          {options.web.filter(({group}) => group === title).map(({id, name, detail}) => (
            <ToolRow key={id} label={name} detail={detail} disabled={disabled} checked={tools.web.includes(id)} onChange={(on) => toggle('web', id, on)} />
          ))}
        </ToolGroup>
      ))}
      {[...new Set(options.operations.map(({group}) => group))].map((title) => (
        <ToolGroup key={title} title={title} className={className}>
          {options.operations.filter(({group}) => group === title).map((item) => (
            <ToolRow key={item.key} label={item.label} detail={item.detail} badge={item.badge} disabled={disabled} checked={tools.operations.includes(item.key)} onChange={(on) => toggle('operations', item.key, on)} />
          ))}
        </ToolGroup>
      ))}
      {tools.web.length > 0 && (
        <div className="max-w-60"><Field label="Web calls per turn">{(props) => <Select {...props} disabled={disabled} value={String(tools.webCallLimit ?? defaultLimit ?? 3)}
          options={[1, 2, 3, 4].map((value) => ({value: String(value), label: String(value)}))}
          onValueChange={(value) => onChange({...tools, webCallLimit: Number(value)})} />}</Field></div>
      )}
    </div>
  );
}

function ToolGroup({title, className, children}: {title: string; className?: string; children: ReactNode}) {
  return (
    <section aria-label={title} className="space-y-2.5">
      <h4 className="text-xs font-medium text-muted">{title}</h4>
      <div className={className}>{children}</div>
    </section>
  );
}

function ToolRow({label, detail, badge, checked, disabled, onChange}: {label: string; detail: string; badge?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void}) {
  return (
    <label className="flex min-w-0 cursor-pointer items-start gap-2.5 text-sm">
      <Checkbox className="mt-0.5" disabled={disabled} checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      <span className="min-w-0">
        <span className="flex items-center gap-2 font-medium">
          <span className="[overflow-wrap:anywhere]">{label}</span>
          {badge ? <Badge tone="neutral">{badge}</Badge> : null}
        </span>
        <span className="block text-xs text-muted [overflow-wrap:anywhere]">{detail}</span>
      </span>
    </label>
  );
}
