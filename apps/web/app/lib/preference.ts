'use client';
import { useCallback, useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const PREFIX = 'madar:';

function read(name: string) {
  try {
    return localStorage.getItem(PREFIX + name);
  } catch {
    // Storage can be switched off. The choice then lasts as long as the page's own default.
    return null;
  }
}

/** A small choice about looks, kept in this browser. Never put business data in it. */
export function usePreference(name: string) {
  const value = useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => read(name),
    () => null,
  );
  const set = useCallback(
    (next: string) => {
      try {
        localStorage.setItem(PREFIX + name, next);
      } catch {
        return;
      }
      listeners.forEach((notify) => notify());
    },
    [name],
  );
  return [value, set] as const;
}
