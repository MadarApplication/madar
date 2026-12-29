'use client';
import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { useIsWide, useReturnFocus } from '../lib/focus';
import { useUiText } from '../lib/lang';
import { IconButton } from './button';
import { BottomSheet } from './overlay';

interface PanelProps {
  /** Changes when another record is shown, so that the reader is told about it. */
  id: string;
  title: string;
  /** Under the title, such as a reference number. */
  subtitle?: ReactNode;
  /** Beside the title: a ring or a picture of the person. */
  mark?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Where the focus goes when nothing on the page opened the panel, such as a shared link. */
  returnTo?: () => HTMLElement | null;
}

/**
 * One record beside its list. On a wide screen the list stays usable, so it is not modal, and
 * choosing another row changes the record. On smaller screens it is a sheet from the bottom.
 */
export function SidePanel(props: PanelProps & { open: boolean }) {
  const wide = useIsWide();
  const { open, ...panel } = props;
  if (wide) return open && <Beside {...panel} />;
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => !next && panel.onClose()}
      title={panel.title}
      description={panel.subtitle}
    >
      {panel.children}
    </BottomSheet>
  );
}

function Beside({ id, title, subtitle, mark, onClose, children, returnTo }: PanelProps) {
  const text = useUiText();
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const focus = useReturnFocus(returnTo);

  useEffect(() => {
    // Moving to a second record: what opened it is a row, not the first record's own buttons.
    if (!panel.current?.contains(document.activeElement)) focus.remember();
    heading.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the record changes
  }, [id]);

  const close = () => {
    onClose();
    focus.giveBack();
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape closes it
    <section
      ref={panel}
      role="dialog"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        // A window opened from here is outside this element, and handles its own Escape.
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (panel.current?.contains(event.target as Node)) close();
      }}
      className="sticky top-0 ms-4 flex max-h-[calc(100dvh-6.5rem)] w-90 shrink-0 animate-enter flex-col rounded-panel border border-line bg-surface"
    >
      <div className="flex items-start gap-3.5 px-4.5 pt-4 pb-3">
        {mark}
        <div className="min-w-0 flex-1">
          <h2
            id={titleId}
            ref={heading}
            tabIndex={-1}
            className="text-section font-semibold text-balance outline-none"
          >
            {title}
          </h2>
          {subtitle && <div className="text-caption text-muted">{subtitle}</div>}
        </div>
        <IconButton label={text.close} onClick={close} className="-me-2 -mt-1.5">
          <X aria-hidden />
        </IconButton>
      </div>
      <div className="relative min-h-0 overflow-y-auto px-4.5 pb-4">{children}</div>
    </section>
  );
}

/** A list with room for the record that is open. */
export const WithPanel = ({ children, panel }: { children: ReactNode; panel: ReactNode }) => (
  <div className="lg:flex lg:items-start">
    <div className="min-w-0 flex-1">{children}</div>
    {panel}
  </div>
);
