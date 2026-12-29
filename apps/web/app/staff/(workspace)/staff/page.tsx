import { StaffDirectory } from '../../../components/staff-directory';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.staff.title);
export default function StaffDirectoryPage() {
  return <StaffDirectory />;
}
