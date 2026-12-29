import { NotificationsPage } from '../../../components/notifications';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.notifications.title);
export default function Page() {
  return <NotificationsPage />;
}
