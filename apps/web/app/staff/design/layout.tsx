import type { ReactNode } from 'react';
import { StaffProviders } from '../../components/staff-providers';

export default function DesignLayout({ children }: { children: ReactNode }) {
  return <StaffProviders>{children}</StaffProviders>;
}
