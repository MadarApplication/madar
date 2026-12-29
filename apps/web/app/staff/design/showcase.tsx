'use client';
import { ActionLink, ActionList, PageBody, PageHeader, Panel, Tabs } from '@madar/ui';
import {
  AppWindow,
  Building2,
  CalendarCheck,
  FileCheck,
  Handshake,
  House,
  Inbox,
  type LucideIcon,
  UsersRound,
} from 'lucide-react';
import Link from 'next/link';
import { useAddress } from '../../lib/list-address';
import { DesignFrame, useSay } from './design-frame';
import { Controls } from './parts/controls';
import { Domain } from './parts/domain';
import { Foundations } from './parts/foundations';
import { Patterns } from './parts/patterns';

const PARTS = ['foundations', 'controls', 'patterns', 'domain', 'screens'] as const;
type Part = (typeof PARTS)[number];

/** Everything the screens are built from, in every state. Document 11 explains the choices. */
export function DesignShowcase() {
  const say = useSay();
  const [params, change] = useAddress();
  const part = PARTS.find((p) => p === params.get('part')) ?? 'foundations';
  const tabs: Record<Part, { label: string; content: React.ReactNode }> = {
    foundations: { label: say('الأساسيات', 'Foundations'), content: <Foundations /> },
    controls: { label: say('المكونات', 'Components'), content: <Controls /> },
    patterns: { label: say('تركيبات الشاشات', 'Patterns'), content: <Patterns /> },
    domain: { label: say('خاص بمدار', 'Madar’s own'), content: <Domain /> },
    screens: { label: say('شاشات كاملة', 'Whole screens'), content: <Screens /> },
  };
  return (
    <DesignFrame title="">
      <PageBody>
        <PageHeader
          title={say('نظام التصميم', 'Design system')}
          description={say(
            'كل حاجة هتتبني منها الشاشات، بكل حالاتها. الأسماء والأرقام هنا متألفة.',
            'Everything the screens are built from, in every state. The names and figures are invented.',
          )}
        />
        <Tabs
          label={say('أجزاء النظام', 'Parts of the system')}
          value={part}
          onChange={(next) => change({ part: next === 'foundations' ? null : next })}
          tabs={PARTS.map((value) => ({ value, ...tabs[value] }))}
        />
      </PageBody>
    </DesignFrame>
  );
}

function Screens() {
  const say = useSay();
  const screens: { href: string; icon: LucideIcon; title: string; text: string }[] = [
    {
      href: '/design/today',
      icon: House,
      title: say('الرئيسية', 'Home'),
      text: say('بعين مدير المبيعات.', 'As a sales manager sees it.'),
    },
    {
      href: '/design/inbox',
      icon: Inbox,
      title: say('صندوق الوارد', 'Inbox'),
      text: say('بعين المنسق.', 'As a coordinator sees it.'),
    },
    {
      href: '/design/viewings',
      icon: CalendarCheck,
      title: say('المعاينات', 'Viewings'),
      text: say('بعين المنسق.', 'As a coordinator sees it.'),
    },
    {
      href: '/design/properties',
      icon: Building2,
      title: say('العقارات', 'Properties'),
      text: say('بعين مدير المبيعات.', 'As a sales manager sees it.'),
    },
    {
      href: '/design/deals',
      icon: Handshake,
      title: say('الصفقات', 'Deals'),
      text: say('بعين مدير المبيعات.', 'As a sales manager sees it.'),
    },
    {
      href: '/design/documents',
      icon: FileCheck,
      title: say('المستندات', 'Documents'),
      text: say(
        'كل حالات الملف، ومكان تجرّب فيه الرفع.',
        'Every state of a file, and a place to try an upload.',
      ),
    },
    {
      href: '/design/staff',
      icon: UsersRound,
      title: say('الموظفين', 'Staff'),
      text: say('الصفحة الحقيقية نفسها، بفريق كامل.', 'The real page, with a full team.'),
    },
    {
      href: '/design/home',
      icon: AppWindow,
      title: say('الموقع العام', 'Public site'),
      text: say('الصفحة الرئيسية للزوار.', 'The visitors’ home page. Arabic only.'),
    },
  ];
  return (
    <Panel flush title={say('شاشات ببيانات متألفة', 'Screens with invented data')}>
      <div className="border-t border-line">
        <ActionList>
          {screens.map((s) => (
            <li key={s.href}>
              <ActionLink as={Link} {...s} />
            </li>
          ))}
        </ActionList>
      </div>
    </Panel>
  );
}
