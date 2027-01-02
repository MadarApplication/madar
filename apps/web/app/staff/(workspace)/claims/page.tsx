import { ClaimList } from '../../../components/claim-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.claimsPage.title);
export default function ClaimsPage() {
  return <ClaimList />;
}
