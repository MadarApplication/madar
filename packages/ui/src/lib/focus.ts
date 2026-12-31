'use client';
import { useEffect, useRef, useSyncExternalStore } from 'react';

/** The page's own title, for when the thing that opened a window is no longer there. */
function focusPageTitle() {
  const title = document.querySelector<HTMLElement>('main h1');
  if (!title) return;
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

/** What had the focus. For an item of a menu that is about to close, the button of that menu. */
function whatHasFocus() {
  const active = document.activeElement;
  const button = active?.closest('[role=menu]')?.getAttribute('aria-labelledby');
  return button ? document.getElementById(button) : active;
}

/**
 * Remembers what had the focus and gives it back. Radix does this only for a window that has its
 * own trigger; opened from code, it leaves a keyboard user at the top of the page.
 */
export function useReturnFocus(fallback?: () => HTMLElement | null) {
  const opener = useRef<HTMLElement | null>(null);
  const around = useRef<Element | null>(null);
  return {
    remember() {
      const active = whatHasFocus();
      opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
      around.current = active?.closest('[role=dialog]') ?? null;
    },
    giveBack() {
      // The window this one was opened from closed with it, and gives the focus back itself.
      if (around.current && !around.current.isConnected) return;
      // A card that moved to another stage is a new element with the same `data-return`.
      const again = opener.current?.dataset.return;
      const target = opener.current?.isConnected
        ? opener.current
        : again
          ? document.querySelector<HTMLElement>(`[data-return="${CSS.escape(again)}"]`)
          : around.current
            ? // The button is gone, because the action worked. The record it was in is still open.
              around.current.querySelector<HTMLElement>('h2')
            : fallback?.();
      if (!target) {
        // Nothing to go back to. Another window may have just placed the focus: leave it there.
        const lost = !document.activeElement || document.activeElement === document.body;
        return lost ? focusPageTitle() : undefined;
      }
      if (target.tagName === 'H2') target.tabIndex = -1;
      target.focus({ preventScroll: target.tagName === 'H2' });
    },
  };
}

/** Matches the `lg` breakpoint in styles.css. On the server the answer is always "wide". */
const WIDE = '(width >= 73.75rem)';
export const useIsWide = () =>
  useSyncExternalStore(
    (notify) => {
      const query = matchMedia(WIDE);
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => matchMedia(WIDE).matches,
    () => true,
  );

/** Asks before the browser leaves the page. The browser shows its own words. */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [active]);
}
