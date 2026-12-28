import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ComponentProps, MouseEvent } from 'react';
import { cn } from '../lib/cn';

export const buttonStyles = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-semibold transition-[color,background-color,border-color,transform] duration-[120ms] select-none not-aria-disabled:active:scale-[0.97] aria-disabled:cursor-not-allowed aria-disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-action text-on-action hover:bg-action-hover',
        /** The one next step in a view. Never use it twice on the same screen. */
        next: 'bg-next text-on-next hover:bg-next-hover',
        secondary: 'border border-control bg-surface text-ink hover:bg-canvas',
        quiet: 'text-action hover:bg-sunken',
        danger: 'bg-danger text-on-action hover:bg-danger-hover',
      },
      size: {
        // 44px touch targets on phones, 40px with a mouse.
        md: 'min-h-11 px-4 text-body md:min-h-10',
        icon: 'size-11 md:size-10',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

/** An icon alone, with its name on hover and on keyboard focus. */
export function IconButton({
  label,
  children,
  className,
  tip = 'below',
  ...props
}: Omit<ButtonProps, 'size' | 'aria-label'> & { label: string; tip?: 'above' | 'below' }) {
  return (
    <span className="group/tip relative inline-flex shrink-0">
      <Button {...props} size="icon" aria-label={label} className={className}>
        {children}
      </Button>
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute end-0 z-(--z-index-toast) rounded-control bg-ink px-2 py-1 text-caption whitespace-nowrap text-on-action opacity-0 transition-[opacity,transform] duration-[120ms] group-hover/tip:opacity-100 group-hover/tip:delay-300 group-has-focus-visible/tip:opacity-100 max-md:hidden',
          tip === 'above'
            ? 'bottom-full mb-1 translate-y-1 group-hover/tip:translate-y-0'
            : 'top-full mt-1 -translate-y-1 group-hover/tip:translate-y-0',
        )}
      >
        {label}
      </span>
    </span>
  );
}

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonStyles> {
  /** Keeps the width, shows progress and ignores further clicks. */
  loading?: boolean;
  /** Renders the child element, such as a link, with the button's look. */
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  loading = false,
  asChild = false,
  disabled,
  children,
  onClick,
  type = 'button',
  ...props
}: ButtonProps) {
  const classes = cn(buttonStyles({ variant, size }), className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  const blocked = loading || disabled;
  return (
    <button
      type={type}
      className={cn(classes, 'relative')}
      // Not `disabled`: that would drop keyboard focus in the middle of an action.
      aria-disabled={blocked || undefined}
      aria-busy={loading || undefined}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (blocked) event.preventDefault();
        else onClick?.(event);
      }}
      {...props}
    >
      <span className={cn('inline-flex items-center gap-2', loading && 'invisible')}>
        {children}
      </span>
      {loading && (
        <span className="absolute inset-0 grid place-items-center">
          <LoaderCircle aria-hidden className="animate-spin" />
          <span className="sr-only">جاري التنفيذ</span>
        </span>
      )}
    </button>
  );
}
