'use client';
import { KeyValues, Ltr, PageHeader, Section } from '@madar/ui';
import { ROLE_LABELS } from './staff-nav';
import { useMe } from './staff-shell';

/** The daily work blocks arrive with their modules in Phase 2. Until then, only real data shows. */
export function StaffHome() {
  const me = useMe();
  return (
    <>
      <PageHeader
        title={`أهلًا ${me.name ?? ''}`}
        description="الشغل اليومي هيظهر هنا مع أول وحدة تتبني."
      />
      <Section title="حسابك">
        <KeyValues
          items={[
            { label: 'رقم الحساب', value: <Ltr>{me.refNo}</Ltr> },
            { label: 'رقم الشغل', value: <Ltr>{me.phone}</Ltr> },
            {
              label: 'الدور',
              value: me.roles.map((r) => ROLE_LABELS[r] ?? r).join('، ') || 'مفيش',
            },
            { label: 'عدد الصلاحيات', value: Object.keys(me.permissions).length },
          ]}
        />
      </Section>
    </>
  );
}
