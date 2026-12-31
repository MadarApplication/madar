import { VerificationList } from '../../../components/verification-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.verifications.title);
export default function VerificationsPage() {
  return <VerificationList />;
}
