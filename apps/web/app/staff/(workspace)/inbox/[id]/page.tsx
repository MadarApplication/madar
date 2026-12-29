import { LeadRecord } from '../../../../components/lead-record';
import { staffMetadata } from '../../../../i18n/server';

/** The name of a client stays out of the title and the browser's history. */
export const generateMetadata = () => staffMetadata((words) => words.inbox.title);
export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  return <LeadRecord id={(await params).id} />;
}
