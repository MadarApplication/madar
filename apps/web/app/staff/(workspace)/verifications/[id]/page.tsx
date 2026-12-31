import { VerificationRecord } from '../../../../components/verification-record';
import { staffMetadata } from '../../../../i18n/server';

/** The name of a person stays out of the title and the browser's history. */
export const generateMetadata = () => staffMetadata((words) => words.verifications.title);
export default async function VerificationPage({ params }: { params: Promise<{ id: string }> }) {
  return <VerificationRecord id={(await params).id} />;
}
