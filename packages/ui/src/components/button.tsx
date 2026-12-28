import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ComponentProps, MouseEvent } from 'react';
import { cn } from '../lib/cn';

export const buttonStyles = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-semibold transition-colors duration-[120ms] select-none aria-disabled:cursor-not-allowed aria-disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0',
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
