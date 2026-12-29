import { PropertyRecord } from '../../../../components/property-record';
import { staffMetadata } from '../../../../i18n/server';

/** The name of a property is for the team, so it stays out of the title and the browser's history. */
export const generateMetadata = () => staffMetadata((words) => words.properties.title);
export default async function PropertyPage({ params }: { params: Promise<{ id: string }> }) {
  return <PropertyRecord id={(await params).id} />;
}
