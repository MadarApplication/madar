import type { Metadata } from 'next';
import { StaffDirectory } from '../../../components/staff-directory';

export const metadata: Metadata = { title: 'الموظفين' };
export default function StaffDirectoryPage() {
  return <StaffDirectory />;
}
