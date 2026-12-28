'use client';
import { X } from 'lucide-react';
import { Dialog as Radix } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Button } from './button';

interface OverlayProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  /** Fills the top of the scrolling part from edge to edge. */
  banner?: ReactNode;
}

function Overlay({ shape, ...p }: OverlayProps & { shape: string }) {
  return (
    <Radix.Root
      {...(p.open !== undefined && { open: p.open })}
      {...(p.onOpenChange && { onOpenChange: p.onOpenChange })}
    >
      {p.trigger && <Radix.Trigger asChild>{p.trigger}</Radix.Trigger>}
      <Radix.Portal>
        <Radix.Overlay className="fixed inset-0 z-(--z-index-drawer) bg-frame/60 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
        <Radix.Content
          {...(!p.description && { 'aria-describedby': undefined })}
          className={cn('fixed flex flex-col bg-surface shadow-dialog focus:outline-none', shape)}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-8">
            <div>
              <Radix.Title className="text-h2 font-bold">{p.title}</Radix.Title>
              {p.description && (
                <Radix.Description className="text-muted">{p.description}</Radix.Description>
              )}
            </div>
            <Radix.Close asChild>
              <Button
                variant="quiet"
                size="icon"
                aria-label="إغلاق"
                className="-me-2 -mt-1 hover:[&_svg]:rotate-90 [&_svg]:transition-transform [&_svg]:duration-[180ms]"
              >
                <X aria-hidden />
              </Button>
            </Radix.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {p.banner}
            <div className="px-5 py-5 sm:px-8">{p.children}</div>
          </div>
          {p.footer && (
            <div className="flex flex-wrap gap-2 border-t border-line px-5 py-4 sm:px-8">
              {p.footer}
            </div>
          )}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

/** For a decision. On phones it rises from the bottom edge. */
export const Dialog = (props: OverlayProps) => (
  <Overlay
    {...props}
    shape="z-(--z-index-dialog) max-h-[90dvh] data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out inset-x-0 bottom-0 rounded-t-panel sm:inset-x-auto sm:bottom-auto sm:start-1/2 sm:top-1/2 sm:w-[min(32rem,calc(100vw-2rem))] sm:-translate-y-1/2 sm:rounded-panel ltr:sm:-translate-x-1/2 rtl:sm:translate-x-1/2"
  />
);

/** For reading or editing a record without leaving the list. Opens from the start edge. */
export const Drawer = ({ wide = false, ...props }: OverlayProps & { wide?: boolean }) => (
  <Overlay
    {...props}
    shape={cn(
      'inset-y-0 start-0 z-(--z-index-dialog) data-[state=closed]:animate-drawer-out data-[state=open]:animate-drawer-in',
      wide ? 'w-[min(42rem,100vw)]' : 'w-[min(24rem,88vw)]',
    )}
  />
);
