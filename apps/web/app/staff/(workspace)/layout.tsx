import type { ReactNode } from 'react';
import { StaffProviders } from '../../components/staff-providers';
import { StaffShell } from '../../components/staff-shell';

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <StaffProviders>
      <StaffShell>{children}</StaffShell>
    </StaffProviders>
  );
}
