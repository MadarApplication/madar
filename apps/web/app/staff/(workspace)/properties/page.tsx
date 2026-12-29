import { PropertyList } from '../../../components/property-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.properties.title);
export default function PropertiesPage() {
  return <PropertyList />;
}
