'use client';
import { X } from 'lucide-react';
import { Dialog as Radix } from 'radix-ui';
import {
  createContext,
  type FormEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { cn } from '../lib/cn';
import { useLeaveWarning, useReturnFocus } from '../lib/focus';
import { useUiText } from '../lib/lang';
import { Button, IconButton } from './button';

interface OverlayProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: ReactNode;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}

/** In the layer of the windows, so that a second window also darkens the one under it. */
const SHADE =
  'fixed inset-0 z-(--z-index-dialog) bg-frame/50 data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in';

const Body = ({ children, footer }: { children: ReactNode; footer?: ReactNode }) => (
  <>
    {/* `relative`: hidden checkboxes would otherwise make the page behind scroll. */}
    <div className="relative min-h-0 flex-1 overflow-y-auto px-4.5 pt-1 pb-4.5">{children}</div>
    {footer && (
      <div className="flex flex-wrap gap-2 border-t border-line bg-canvas px-4.5 py-3.5 max-md:pb-[max(0.875rem,env(safe-area-inset-bottom))] max-md:*:flex-1">
        {footer}
      </div>
    )}
  </>
);

function Overlay({ shape, bare = false, ...p }: OverlayProps & { shape: string; bare?: boolean }) {
  const text = useUiText();
  const focus = useReturnFocus();
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <Radix.Root
      {...(p.open !== undefined && { open: p.open })}
      {...(p.onOpenChange && { onOpenChange: p.onOpenChange })}
    >
      {p.trigger && <Radix.Trigger asChild>{p.trigger}</Radix.Trigger>}
      <Radix.Portal>
        <Radix.Overlay className={SHADE} />
        <Radix.Content
          {...(!p.description && { 'aria-describedby': undefined })}
          // To the title, so that it is read first. The first control is the one that closes it.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            focus.remember();
            title.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            focus.giveBack();
          }}
          className={cn(
            'fixed z-(--z-index-dialog) flex flex-col overflow-hidden bg-surface shadow-dialog focus:outline-none',
            shape,
          )}
        >
          <div className="flex items-start justify-between gap-3 px-4.5 pt-4 pb-3">
            <div className="min-w-0">
              <Radix.Title
                ref={title}
                tabIndex={-1}
                className="text-lead font-semibold text-balance outline-none"
              >
                {p.title}
              </Radix.Title>
              {p.description && (
                <Radix.Description className="text-caption text-muted">
                  {p.description}
                </Radix.Description>
              )}
            </div>
            <Radix.Close asChild>
              <IconButton label={text.close} className="-me-2 -mt-1">
                <X aria-hidden />
              </IconButton>
            </Radix.Close>
          </div>
          {bare ? p.children : <Body footer={p.footer}>{p.children}</Body>}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}

const FROM_BELOW =
  'max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[88dvh] max-md:rounded-t-phone max-md:data-[state=closed]:animate-sheet-out max-md:data-[state=open]:animate-sheet-in';

/** For a decision. On phones it rises from the bottom edge. */
export const Dialog = (props: OverlayProps) => (
  <Overlay
    {...props}
    shape={cn(
      FROM_BELOW,
      'md:start-1/2 md:top-1/2 md:max-h-[88dvh] md:w-[min(30rem,calc(100vw-2rem))] md:-translate-y-1/2 md:rounded-sheet md:data-[state=closed]:animate-dialog-out md:data-[state=open]:animate-dialog-in ltr:md:-translate-x-1/2 rtl:md:translate-x-1/2',
    )}
  />
);

const DirtyContext = createContext<(dirty: boolean) => void>(() => {});

/** For filling in a form without leaving the list. It opens from the end edge. Holds a DrawerForm. */
export function Drawer(
  props: Omit<OverlayProps, 'footer'> & { open: boolean; onOpenChange: (open: boolean) => void },
) {
  const text = useUiText();
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  useLeaveWarning(dirty && props.open);
  return (
    <Overlay
      {...props}
      bare
      onOpenChange={(open) => {
        if (!open && dirty) setAsking(true);
        else props.onOpenChange(open);
      }}
      shape="inset-y-0 end-0 w-[min(27.5rem,100vw)] data-[state=closed]:animate-drawer-out data-[state=open]:animate-drawer-in"
    >
      <DirtyContext.Provider value={setDirty}>{props.children}</DirtyContext.Provider>
      <Dialog
        open={asking}
        onOpenChange={setAsking}
        title={text.unsavedTitle}
        footer={
          <>
            <Button variant="primary" onClick={() => setAsking(false)}>
              {text.keepEditing}
            </Button>
            <Button
              onClick={() => {
                setAsking(false);
                props.onOpenChange(false);
              }}
            >
              {text.discard}
            </Button>
          </>
        }
      >
        <p>{text.unsavedText}</p>
      </Dialog>
    </Overlay>
  );
}

/**
 * The fields, and below them the buttons that stay in view. While it is `dirty`, closing the drawer
 * asks first. Closing it from code, after saving, never asks.
 */
export function DrawerForm({
  dirty,
  onSubmit,
  footer,
  children,
}: {
  dirty: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const report = useContext(DirtyContext);
  useEffect(() => {
    report(dirty);
    return () => report(false);
  }, [dirty, report]);
  return (
    <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
      <Body footer={footer}>
        <div className="flex flex-col gap-5">{children}</div>
      </Body>
    </form>
  );
}

/** A record or a menu that rises from the bottom, on phones and tablets. */
export const BottomSheet = (props: OverlayProps) => (
  <Overlay
    {...props}
    shape="inset-x-0 bottom-0 max-h-[84dvh] rounded-t-phone data-[state=closed]:animate-sheet-out data-[state=open]:animate-sheet-in"
  />
);
