import type {ButtonHTMLAttributes} from 'react';
import type {VariantProps} from 'class-variance-authority';
import {LoaderCircle} from 'lucide-react';
import {cn} from '@/lib/cn';
import {buttonVariants} from './button-variants';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Shows a spinner and disables the button while something is happening. */
  loading?: boolean;
}

export function Button({className, variant, size, loading, disabled, children, type = 'button', ...props}: ButtonProps) {
  return (
    <button type={type} className={cn(buttonVariants({variant, size}), variant === 'link' && 'h-auto', className)} aria-busy={loading || undefined} disabled={disabled || loading} {...props}>
      {loading ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
      {children}
    </button>
  );
}
