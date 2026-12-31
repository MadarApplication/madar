import { ProtectionList } from '../../../components/protection-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.protections.title);
export default function ProtectionsPage() {
  return <ProtectionList />;
}
