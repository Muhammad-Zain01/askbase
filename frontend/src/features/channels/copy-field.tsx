import {Copy} from 'lucide-react';
import {cn} from '@/lib/cn';
import {SettingsRow} from '@/features/settings/settings-row';
import {Button} from '@/ui/button';
import {Field, controlBox} from '@/ui/input';
import {toast} from '@/ui/toast';

/**
 * Text to copy: a link, a snippet or a key, in a recessed monospace box with a copy button. It is read-only and
 * selects itself when focused. `row` lays it out as a settings row instead of a stacked field. `fit` makes a multiline box
 * as high as its text; a browser that cannot do that shows `rows`.
 */
export function CopyField({label, value, hint, multiline = false, rows = 3, fit = false, row = false}: {label: string; value: string; hint?: string; multiline?: boolean; rows?: number; fit?: boolean; row?: boolean}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast('Copied');
    } catch {
      toast.error('Could not copy. Select the text and copy it instead.');
    }
  };
  const Item = row ? SettingsRow : Field;
  return (
    <Item label={label} hint={hint}>
      {(props) => (
        <div className={cn(controlBox, 'flex gap-1 pr-1', multiline ? 'items-start py-1 pl-2.5' : 'h-(--control-h) items-center pl-2.5')}>
          {multiline ? (
            <textarea {...props} readOnly rows={rows} value={value} onFocus={(event) => event.target.select()} className={cn('min-w-0 flex-1 resize-none bg-transparent py-0.5 font-mono text-xs outline-none', fit && 'field-sizing-content')} />
          ) : (
            <input {...props} readOnly value={value} onFocus={(event) => event.target.select()} className="h-full min-w-0 flex-1 bg-transparent font-mono text-xs outline-none" />
          )}
          <Button variant="ghost" size="sm" onClick={() => void copy()} aria-label={`Copy ${label.toLowerCase()}`}>
            <Copy aria-hidden />
            Copy
          </Button>
        </div>
      )}
    </Item>
  );
}
