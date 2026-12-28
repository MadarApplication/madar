import type { Permission } from '@madar/contracts';
import {
  Banknote,
  Building2,
  CalendarCheck,
  ChartNoAxesColumn,
  ClipboardCheck,
  FileSignature,
  House,
  Inbox,
  type LucideIcon,
  MapPinPlus,
  ScrollText,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';

export interface NavItem {
  label: string;
  icon: LucideIcon;
  /** Shown when the person holds any of these. Empty means everyone. */
  needs: Permission[];
  /** Absent until the module is built. The item then shows as text, not as a dead link. */
  href?: string;
}

export const NAV: { title: string; items: NavItem[] }[] = [
  {
    title: 'الشغل اليومي',
    items: [
      { label: 'الرئيسية', icon: House, needs: [], href: '/' },
      { label: 'صندوق الوارد', icon: Inbox, needs: ['lead.read'] },
      { label: 'المعاينات', icon: CalendarCheck, needs: ['viewing.schedule'] },
      { label: 'المبيعات', icon: ChartNoAxesColumn, needs: ['report.sales'] },
    ],
  },
  {
    title: 'العقارات',
    items: [
      { label: 'العقارات', icon: Building2, needs: ['property.update'] },
      { label: 'إدخال ميداني', icon: MapPinPlus, needs: ['property.create'] },
      {
        label: 'المراجعات',
        icon: ClipboardCheck,
        needs: ['property.review_first', 'property.review_second'],
      },
    ],
  },
  {
    title: 'الصفقات والفلوس',
    items: [
      { label: 'الصفقات', icon: FileSignature, needs: ['deal.read'] },
      { label: 'العمولات والتحصيل', icon: Banknote, needs: ['commission.read'] },
      { label: 'الحماية', icon: ShieldCheck, needs: ['lead.read'] },
    ],
  },
  {
    title: 'الإدارة',
    items: [
      { label: 'الموظفين', icon: UsersRound, needs: ['staff.manage'] },
      { label: 'سجل التدقيق', icon: ScrollText, needs: ['audit.read'] },
    ],
  },
];

export const ROLE_LABELS: Record<string, string> = {
  coordinator: 'منسق',
  sales: 'مبيعات',
  sales_manager: 'مدير مبيعات',
  finance: 'مالية',
  executive: 'الإدارة العليا',
  data_collector: 'جامع بيانات',
  system_reviewer: 'مسؤول السيستم',
};

/** Convenience only: the API and the database decide what is really allowed. */
export function visibleNav(permissions: Record<string, string>) {
  return NAV.map((group) => ({
    ...group,
    items: group.items.filter((i) => i.needs.length === 0 || i.needs.some((p) => p in permissions)),
  })).filter((group) => group.items.length > 0);
}
