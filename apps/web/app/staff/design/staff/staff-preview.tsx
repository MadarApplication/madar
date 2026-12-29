'use client';
import { StaffPage } from '../../../components/staff-directory';
import { useWords } from '../../../i18n/words';
import { DEMO_AREAS, DEMO_STAFF } from '../demo';
import { DesignFrame } from '../design-frame';

export function StaffPreview() {
  const { staff } = useWords();
  return (
    <DesignFrame title={staff.title} current="/design/staff">
      <StaffPage
        staff={DEMO_STAFF}
        areas={DEMO_AREAS}
        onDone={() => Promise.resolve()}
        onStale={() => undefined}
      />
    </DesignFrame>
  );
}
