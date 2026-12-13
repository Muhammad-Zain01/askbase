import {useId, type InputHTMLAttributes, type ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {InfoTip} from './info-tip';

/** The box every text control shares: border, focus ring, invalid and disabled states. */
export const controlBox =
  'rounded-md border border-fg/15 bg-surface text-fg shadow-xs transition-[border-color,box-shadow] hover:border-fg/30 focus-within:border-primary focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_18%,transparent)] has-[[aria-invalid=true]]:border-danger has-[:is(input,textarea):disabled]:cursor-not-allowed has-[:is(input,textarea):disabled]:opacity-55';

const bare = 'h-full w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted/80 disabled:cursor-not-allowed';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** An icon or text inside the box, before the text (a search icon, "https://"). */
  leading?: ReactNode;
  /** Something inside the box, after the text (a unit, a keyboard hint, a clear button). */
  trailing?: ReactNode;
}

export function Input({className, leading, trailing, ...props}: InputProps) {
  return (
    <div className={cn(controlBox, 'flex h-(--control-h) items-center gap-2.5 px-3', className)}>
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
  const messageId = `${id}-message`;
  const message = error ?? hint;
  const controlProps = {id, 'aria-describedby': message ? messageId : undefined, 'aria-invalid': error ? true : undefined};
  const linked = typeof children === 'function';
  // Without the function form the whole field is the label, so clicking the name still focuses the control.
  const Wrapper = linked ? 'div' : 'label';
  const Name = linked ? 'label' : 'span';
  return (
    <Wrapper className={cn('block space-y-2', className)}>
      <span className="flex items-center gap-1.5 text-sm font-medium">
        <Name {...(linked ? {htmlFor: id} : {})}>{label}</Name>
        {info && linked ? <InfoTip label={label}>{info}</InfoTip> : null}
        {optional ? <span className="ml-auto font-normal text-muted">Optional</span> : null}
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
