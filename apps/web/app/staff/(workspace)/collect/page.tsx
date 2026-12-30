import { CollectScreen } from '../../../components/prospect-list';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.properties.addTitle);
export default async function CollectPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { from, kind } = await searchParams;
  return (
    <CollectScreen
      from={typeof from === 'string' ? from : undefined}
      kind={kind === 'referral' ? 'referral' : 'thread'}
    />
  );
}
