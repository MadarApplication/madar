'use client';
import { useState } from 'react';
import { StaffPage } from '../../../components/staff-directory';
import { StaffRecord } from '../../../components/staff-record';
import { Frame } from '../../../components/staff-shell';
import { DEMO_AREAS, DEMO_ME, DEMO_STAFF } from '../demo';

export function StaffPreview() {
  const [openId, setOpenId] = useState<string | null>(null);
  const close = () => setOpenId(null);
  return (
    <Frame me={DEMO_ME}>
      <StaffPage
        staff={DEMO_STAFF}
        areas={DEMO_AREAS}
        onOpen={setOpenId}
        actions={<p className="font-semibold">بيانات تجريبية</p>}
      />
      <StaffRecord
        member={DEMO_STAFF.find((s) => s.id === openId)}
        areas={DEMO_AREAS}
        onClose={close}
        onDone={close}
        onStale={close}
      />
    </Frame>
  );
}
