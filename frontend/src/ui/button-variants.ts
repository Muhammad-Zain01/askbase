import {cva} from 'class-variance-authority';

/** The look of a button, also used to style links as buttons: <Link className={buttonVariants({variant: 'outline'})}>. */
export const buttonVariants = cva(
  'pressable focus-ring inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** The one main action on a screen. */
        primary: 'raised bg-primary text-primary-text',
        /** A second action next to the primary one. */
        outline: 'border border-fg/15 bg-surface text-fg shadow-xs hover:border-primary/35 hover:bg-primary/4 active:bg-primary/10',
        /** Quiet filled button, for toolbars. */
        secondary: 'bg-surface-alt text-fg hover:bg-fg/8',
        /** Tinted with the brand colour: an action that should stand out without shouting. */
        soft: 'bg-primary/10 text-primary hover:bg-primary/16',
        ghost: 'text-muted hover:bg-surface-alt hover:text-fg',
        destructive: 'raised bg-danger text-white',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:underline',
      },
      size: {
        xs: 'h-7 rounded-sm px-2 text-xs [&_svg]:size-3.5',
        sm: 'h-[calc(var(--control-h)-4px)] px-2.5 text-xs',
        md: 'h-(--control-h) px-4 text-sm',
        lg: 'h-[calc(var(--control-h)+8px)] px-4 text-sm',
        icon: 'size-(--control-h)',
        'icon-sm': 'size-[calc(var(--control-h)-6px)] [&_svg]:size-3.5',
      },
    },
    defaultVariants: {variant: 'primary', size: 'md'},
  },
);
