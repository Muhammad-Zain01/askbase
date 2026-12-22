import {Input, type InputProps} from './input';

/** A color as #rrggbb: a swatch that opens the browser's own color picker, and the value to type or paste. */
export function ColorInput({value, picked, onValueChange, ...props}: Omit<InputProps, 'value' | 'onChange' | 'leading' | 'type'> & {
  value: string;
  /** The last valid color, for the swatch while the typed value is incomplete. */
  picked: string;
  onValueChange: (value: string) => void;
}) {
  return (
    <Input {...props} value={value} spellCheck={false} autoCapitalize="none" autoComplete="off" maxLength={9} placeholder="#1d4ed8"
      onChange={(event) => onValueChange(event.target.value)}
      leading={
        <input type="color" aria-label="Pick a color" value={picked} onChange={(event) => onValueChange(event.target.value)}
          className="focus-ring size-5 cursor-pointer appearance-none rounded-sm border-0 bg-transparent p-0 [&::-moz-color-swatch]:rounded-sm [&::-moz-color-swatch]:border [&::-moz-color-swatch]:border-border [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border [&::-webkit-color-swatch]:border-border" />
      } />
  );
}
