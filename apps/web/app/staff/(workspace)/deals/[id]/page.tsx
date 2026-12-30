import { DealRecord } from '../../../../components/deal-record';
import { staffMetadata } from '../../../../i18n/server';

/** The name of a client stays out of the title and the browser's history. */
export const generateMetadata = () => staffMetadata((words) => words.deals.title);
export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  return <DealRecord id={(await params).id} />;
}
