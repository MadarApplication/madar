import { ViewingList } from '../../../components/viewing-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.viewings.title);
export default function ViewingsPage() {
  return <ViewingList />;
}
