import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ComponentProps, MouseEvent } from 'react';
import { cn } from '../lib/cn';
import { BusyText } from './busy-text';
import { Tooltip } from './tooltip';

export const buttonStyles = cva(
  'relative inline-flex shrink-0 items-center justify-center gap-2 rounded-control border border-transparent font-medium whitespace-nowrap transition-[color,background-color,border-color] select-none not-aria-disabled:active:translate-y-px [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** The next valid step. At most one in a view. */
        primary: 'bg-action text-on-action not-aria-disabled:hover:bg-action-hover',
        secondary:
          'border-line-strong bg-surface text-ink shadow-control not-aria-disabled:hover:border-control not-aria-disabled:hover:bg-canvas',
        quiet:
          'text-muted not-aria-disabled:hover:bg-sunken not-aria-disabled:hover:text-ink [&_svg]:text-current',
        danger: 'bg-danger text-on-danger not-aria-disabled:hover:bg-danger-hover',
      },
      size: {
        // 44px touch targets on phones, 36px with a mouse.
        md: 'min-h-11 px-4 text-body md:min-h-9 md:px-3.5',
        sm: 'min-h-11 px-3 text-caption md:min-h-8',
        icon: 'size-11 md:size-9',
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

const BLOCKED =
  'aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:bg-sunken aria-disabled:text-muted aria-disabled:shadow-none';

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
  const classes = cn(buttonStyles({ variant, size }), !loading && BLOCKED, className);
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
      className={classes}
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
          <BusyText />
        </span>
      )}
    </button>
  );
}

/** An icon alone, with its name on hover and on keyboard focus. */
export function IconButton({
  label,
  side = 'bottom',
  variant = 'quiet',
  ...props
}: Omit<ButtonProps, 'size' | 'aria-label'> & {
  label: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
}) {
  return (
    <Tooltip label={label} side={side}>
      <Button {...props} variant={variant} size="icon" aria-label={label} />
    </Tooltip>
  );
}
