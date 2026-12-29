'use client';
import { Tooltip as Radix } from 'radix-ui';
import type { ReactNode } from 'react';

/** One for the whole application, so that moving along a row of icons shows each name at once. */
export const TooltipProvider = ({ children }: { children: ReactNode }) => (
  <Radix.Provider delayDuration={350} skipDelayDuration={200}>
    {children}
  </Radix.Provider>
);

/**
 * The name of a control that shows only an icon. It repeats the control's own accessible name, so
 * nothing is lost on a phone, where there is no hover. Never put new information here.
 */
export function Tooltip({
  label,
  side = 'bottom',
  hidden = false,
  children,
}: {
  label: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  /** When the name is already written on screen. */
  hidden?: boolean;
  children: ReactNode;
}) {
  if (hidden) return children;
  return (
    <Radix.Root>
      {/* The control already has this name. A description with the same words would be read twice. */}
      <Radix.Trigger asChild aria-describedby={undefined}>
        {children}
      </Radix.Trigger>
      <Radix.Portal>
        <Radix.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          aria-hidden
          className="z-(--z-index-tooltip) animate-fade-in rounded-control border border-frame-line bg-frame px-2 py-0.5 text-caption text-on-frame shadow-menu"
        >
          {label}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
