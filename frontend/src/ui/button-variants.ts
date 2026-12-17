import {cva} from 'class-variance-authority';

/** The look of a button, also used to style links as buttons: <Link className={buttonVariants({variant: 'outline'})}>.
 * Primary, outline and destructive are keys with a soft shadow that squeeze when pressed; the rest are flat. */
export const buttonVariants = cva(
  'pressable focus-ring inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** The one main action on a screen. */
        primary: 'bevel bg-primary text-primary-text',
        /** Every other action: a neutral key. */
        outline: 'bevel-neutral text-fg',
        /** Quiet filled button, for toolbars. */
        secondary: 'bg-fg/6 text-fg hover:bg-fg/10 active:bg-fg/12',
        /** Tinted primary: an action that should stand out without a raised key. */
        soft: 'bg-primary/8 text-primary hover:bg-primary/12 active:bg-primary/16',
        ghost: 'text-muted hover:bg-fg/6 hover:text-fg active:bg-fg/10',
        destructive: 'bevel bg-danger text-white',
        link: 'text-link h-auto px-0 active:scale-100',
      },
      size: {
        xs: 'h-7 rounded-md px-2.5 text-xs [&_svg]:size-3.5',
        sm: 'h-8 px-3 text-xs [&_svg]:size-3.5',
        md: 'h-(--control-h) px-4 text-sm',
        lg: 'h-10 px-5 text-sm',
        icon: 'size-(--control-h)',
        'icon-sm': 'size-8 [&_svg]:size-4',
      },
    },
    defaultVariants: {variant: 'primary', size: 'md'},
  },
);
