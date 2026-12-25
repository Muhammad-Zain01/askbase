import {useId, type ComponentPropsWithRef, type ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {Badge} from './badge';
import {InfoTip} from './info-tip';

/** The flat box every text control shares: border, focus ring, invalid and disabled states. */
export const controlBox =
  'recessed rounded-lg text-fg transition-[border-color,box-shadow] hover:border-(--edge-strong) focus-within:border-accent focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_15%,transparent)] has-[[aria-invalid=true]]:border-danger has-[:is(input,textarea):disabled]:cursor-not-allowed has-[:is(input,textarea):disabled]:opacity-55';

const bare = 'h-full w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted/70 disabled:cursor-not-allowed';

export interface InputProps extends ComponentPropsWithRef<'input'> {
  /** An icon or text inside the box, before the text (a search icon, "https://"). */
  leading?: ReactNode;
  /** Something inside the box, after the text (a unit, a keyboard hint, a clear button). */
  trailing?: ReactNode;
}

export function Input({className, leading, trailing, ...props}: InputProps) {
  return (
    <div className={cn(controlBox, 'flex h-(--control-h) items-center gap-2 px-3', className)}>
      {leading ? <span className="flex shrink-0 items-center text-muted [&_svg]:size-4">{leading}</span> : null}
      <input className={bare} {...props} />
      {trailing ? <span className="flex shrink-0 items-center text-xs text-muted [&_svg]:size-4">{trailing}</span> : null}
    </div>
  );
}

/**
 * A label, a control and one line of help or an error. The control gets an id, and the help is linked to it for
 * screen readers. Pass a function as children to receive those props: {(props) => <Input {...props} />}.
 * `info` puts background information behind an "i" button next to the label; it needs the function form, because a
 * button inside a wrapping <label> would take the control's place.
 */
export function Field({label, hint, info, error, optional, className, children}: {label: string; hint?: ReactNode; info?: ReactNode; error?: string; optional?: boolean; className?: string; children: ReactNode | ((props: {id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean}) => ReactNode)}) {
  const id = useId();
  const optionalId = `${id}-optional`;
  const messageId = `${id}-message`;
  const message = error ?? hint;
  const describedBy = [optional && optionalId, message && messageId].filter(Boolean).join(' ');
  const controlProps = {id, 'aria-describedby': describedBy || undefined, 'aria-invalid': error ? true : undefined};
  const linked = typeof children === 'function';
  // Without the function form the whole field is the label, so clicking the name still focuses the control.
  const Wrapper = linked ? 'div' : 'label';
  const Name = linked ? 'label' : 'span';
  return (
    <Wrapper className={cn('block space-y-2', className)}>
      <span className="field-name flex items-center gap-1 text-xs font-medium">
        <Name {...(linked ? {htmlFor: id} : {})}>{label}</Name>
        {optional ? <Badge id={optionalId} className="ml-1 h-5 px-2 font-normal">Optional</Badge> : null}
        {info && linked ? <InfoTip label={label}>{info}</InfoTip> : null}
      </span>
      {linked ? children(controlProps) : children}
      {message ? (
        <span id={messageId} className={cn('block text-xs', error ? 'text-danger' : 'text-muted')}>
          {message}
        </span>
      ) : null}
    </Wrapper>
  );
}
