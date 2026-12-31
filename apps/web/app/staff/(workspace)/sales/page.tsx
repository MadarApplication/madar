import { SalesDashboard } from '../../../components/sales-dashboard';
import { staffMetadata } from '../../../i18n/server';

export const generateMetadata = () => staffMetadata((words) => words.sales.title);
export default function SalesPage() {
  return <SalesDashboard />;
}
