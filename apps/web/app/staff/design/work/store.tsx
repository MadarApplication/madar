'use client';
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react';
import { DEALS } from './deals';
import type { Work } from './model';
import { PROPERTIES } from './properties';
import { REQUESTS, VIEWINGS } from './requests';

const START: Work = {
  properties: PROPERTIES,
  requests: REQUESTS,
  viewings: VIEWINGS,
  deals: DEALS,
};

const WorkContext = createContext<{
  work: Work;
  run: (change: (work: Work) => Work) => void;
} | null>(null);

/**
 * One set of invented records under all the demo screens, so that a viewing set in the inbox shows
 * among the viewings. It lives in this tab and starts again when the page is loaded again.
 */
export function WorkProvider({ children }: { children: ReactNode }) {
  const [work, setWork] = useState(START);
  const value = useMemo(
    () => ({ work, run: (change: (work: Work) => Work) => setWork(change) }),
    [work],
  );
  return <WorkContext.Provider value={value}>{children}</WorkContext.Provider>;
}

export function useWork() {
  const context = useContext(WorkContext);
  if (!context) throw new Error('useWork needs WorkProvider above it');
  return context;
}
