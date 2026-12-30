import { DealList } from '../../../components/deal-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.deals.title);
export default function DealsPage() {
  return <DealList />;
}
