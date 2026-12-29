import { AuditLog } from '../../../components/audit-log';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.audit.title);
export default function AuditPage() {
  return <AuditLog />;
}
