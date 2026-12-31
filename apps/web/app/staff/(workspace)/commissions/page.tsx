import { CommissionList } from '../../../components/commission-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.commission.listTitle);
export default function CommissionsPage() {
  return <CommissionList />;
}
