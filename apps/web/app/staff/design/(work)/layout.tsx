import type { ReactNode } from 'react';
import { WorkProvider } from '../work/store';

/** The demo screens share one set of invented records. */
export default function WorkDemoLayout({ children }: { children: ReactNode }) {
  return <WorkProvider>{children}</WorkProvider>;
}
