import { DataRequestList } from '../../../components/data-request-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.dataRequests.title);
export default function DataRequestsPage() {
  return <DataRequestList />;
}
