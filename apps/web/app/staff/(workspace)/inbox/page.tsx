import { LeadList } from '../../../components/lead-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.inbox.title);
export default function InboxPage() {
  return <LeadList />;
}
