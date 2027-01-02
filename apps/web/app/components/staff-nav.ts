import type { Permission } from '@madar/contracts';
import {
  BadgeCheck,
  Banknote,
  Building2,
  CalendarCheck,
  ChartNoAxesColumn,
  ClipboardCheck,
  Handshake,
  House,
  Inbox,
  MapPinPlus,
  ScrollText,
  Scale,
  ShieldCheck,
  UserX,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { Words } from '../i18n/ar';

type Label = keyof Words['nav'];
export interface NavItem {
  label: Label;
  icon: LucideIcon;
  /** Shown when the person holds any of these. Empty means everyone. */
  needs: Permission[];
  /** Absent until the module is built. The item then shows as text, not as a dead link. */
  href?: string;
  /** Part of the portals, which may be switched off. */
  portals?: true;
  /** How much in there waits for someone. */
  count?: { value: number; text: string };
}
export interface NavGroup {
  title: Label;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    title: 'daily',
    items: [
      { label: 'home', icon: House, needs: [], href: '/' },
      { label: 'inbox', icon: Inbox, needs: ['lead.read'], href: '/inbox' },
      { label: 'viewings', icon: CalendarCheck, needs: ['viewing.schedule'], href: '/viewings' },
      { label: 'sales', icon: ChartNoAxesColumn, needs: ['report.sales'], href: '/sales' },
    ],
  },
  {
    title: 'estate',
    items: [
      {
        label: 'properties',
        icon: Building2,
        needs: ['property.update', 'property.source_approve'],
        href: '/properties',
      },
      { label: 'collect', icon: MapPinPlus, needs: ['property.create'], href: '/collect' },
      {
        label: 'reviews',
        icon: ClipboardCheck,
        needs: ['property.review_first', 'property.review_second', 'property.source_approve'],
        href: '/reviews',
      },
    ],
  },
  {
    title: 'money',
    items: [
      { label: 'deals', icon: Handshake, needs: ['deal.read'], href: '/deals' },
      { label: 'finance', icon: Banknote, needs: ['commission.read'], href: '/commissions' },
      { label: 'protection', icon: ShieldCheck, needs: ['lead.read'], href: '/protections' },
      {
        label: 'claims',
        icon: Scale,
        needs: ['protection.decide', 'claim.open', 'claim.decide'],
        href: '/claims',
        portals: true,
      },
    ],
  },
  {
    title: 'admin',
    items: [
      { label: 'verifications', icon: BadgeCheck, needs: ['role.verify'], href: '/verifications' },
      { label: 'dataRequests', icon: UserX, needs: ['privacy.manage'], href: '/data-requests' },
      { label: 'staff', icon: UsersRound, needs: ['staff.manage'], href: '/staff' },
      { label: 'audit', icon: ScrollText, needs: ['audit.read'], href: '/audit' },
    ],
  },
];

/** Convenience only: the API and the database decide what is really allowed. */
export function visibleNav(permissions: Record<string, string>, portals = false): NavGroup[] {
  return NAV.map((group) => ({
    ...group,
    items: group.items.filter(
      (i) =>
        (portals || !i.portals) && (i.needs.length === 0 || i.needs.some((p) => p in permissions)),
    ),
  })).filter((group) => group.items.length > 0);
}
