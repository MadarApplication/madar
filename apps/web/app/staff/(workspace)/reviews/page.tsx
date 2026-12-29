import { PropertyList } from '../../../components/property-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.properties.reviewsTitle);
export default function ReviewsPage() {
  return <PropertyList waiting />;
}
