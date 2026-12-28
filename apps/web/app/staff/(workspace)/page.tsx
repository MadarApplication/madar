import type { Metadata } from 'next';
import { StaffHome } from '../../components/staff-home';

export const metadata: Metadata = { title: 'الرئيسية' };
export default function StaffHomePage() {
  return <StaffHome />;
}
