import {cva} from 'class-variance-authority';

/** The look of a button, also used to style links as buttons: <Link className={buttonVariants({variant: 'outline'})}>. */
export const buttonVariants = cva(
  'focus-ring inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-[background-color,border-color,color,box-shadow] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** The one main action on a screen. */
        primary: 'bg-primary text-primary-text shadow-xs hover:bg-primary/88 active:bg-primary/80',
        /** A second action next to the primary one. */
        outline: 'border border-border bg-surface text-fg shadow-xs hover:border-fg/20 hover:bg-surface-alt/60',
        /** Quiet filled button, for toolbars. */
        secondary: 'bg-surface-alt text-fg hover:bg-fg/8',
        /** Tinted with the brand colour: an action that should stand out without shouting. */
        soft: 'bg-primary/10 text-primary hover:bg-primary/16',
        ghost: 'text-muted hover:bg-surface-alt hover:text-fg',
        destructive: 'bg-danger text-white shadow-xs hover:bg-danger/88',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:underline',
      },
      size: {
        xs: 'h-6 rounded-sm px-2 text-xs [&_svg]:size-3.5',
        sm: 'h-[calc(var(--control-h)-4px)] px-2.5 text-xs',
        md: 'h-(--control-h) px-3 text-sm',
        lg: 'h-[calc(var(--control-h)+8px)] px-4 text-sm',
        icon: 'size-(--control-h)',
        'icon-sm': 'size-[calc(var(--control-h)-6px)] [&_svg]:size-3.5',
      },
    },
    defaultVariants: {variant: 'primary', size: 'md'},
  },
);
