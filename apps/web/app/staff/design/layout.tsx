import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { StaffProviders } from '../../components/staff-providers';

export const dynamic = 'force-dynamic';

/** Internal, with invented records. Every page under here is closed anywhere else, also new ones. */
export default function DesignLayout({ children }: { children: ReactNode }) {
  if (!['development', 'staging'].includes(process.env.APP_ENV ?? '')) notFound();
  return <StaffProviders>{children}</StaffProviders>;
}
