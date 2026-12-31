import { DataRequestRecord } from '../../../../components/data-request-record';
import { staffMetadata } from '../../../../i18n/server';

/** The name of a person stays out of the title and the browser's history. */
export const generateMetadata = () => staffMetadata((words) => words.dataRequests.title);
export default async function DataRequestPage({ params }: { params: Promise<{ id: string }> }) {
  return <DataRequestRecord id={(await params).id} />;
}
