import {cva} from 'class-variance-authority';

/** The look of a button, also used to style links as buttons: <Link className={buttonVariants({variant: 'outline'})}>.
 * Primary, outline and destructive are raised keys that sink when pressed; the rest are flat. */
export const buttonVariants = cva(
  'pressable focus-ring inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** The one main action on a screen. */
        primary: 'bevel bg-primary text-primary-text',
        /** Every other action: a neutral raised key. */
        outline: 'bevel-neutral text-fg',
        /** Quiet filled button, for toolbars. */
        secondary: 'bg-fg/6 text-fg hover:bg-fg/10 active:bg-fg/12',
        /** Tinted blue: an action that should stand out without a raised key. */
        soft: 'bg-accent/8 text-accent hover:bg-accent/12 active:bg-accent/16',
        ghost: 'text-muted hover:bg-fg/6 hover:text-fg active:bg-fg/10',
        destructive: 'bevel bg-danger text-white',
        link: 'h-auto px-0 text-fg underline decoration-fg/30 underline-offset-2 hover:decoration-fg active:scale-100',
      },
      size: {
        xs: 'h-6 rounded-sm px-2 text-xs [&_svg]:size-3',
        sm: 'h-7 px-2.5 text-xs',
        md: 'h-(--control-h) px-3 text-sm',
        lg: 'h-9 px-4 text-sm',
        icon: 'size-(--control-h) [&_svg]:size-4',
        'icon-sm': 'size-7',
      },
    },
    defaultVariants: {variant: 'primary', size: 'md'},
  },
);
