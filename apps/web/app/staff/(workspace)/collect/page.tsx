import { AddProperty } from '../../../components/property-form';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.properties.addTitle);
export default function CollectPage() {
  return <AddProperty />;
}
