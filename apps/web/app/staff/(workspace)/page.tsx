import { StaffHome } from '../../components/staff-home';
import { staffMetadata } from '../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.home.title);
export default function StaffHomePage() {
  return <StaffHome />;
}
