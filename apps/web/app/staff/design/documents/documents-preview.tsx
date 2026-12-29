'use client';
import { type DocumentKind, type DocumentView } from '@madar/contracts';
import { PageBody, PageHeader, Panel } from '@madar/ui';
import { DocumentCard, type Step } from '../../../components/document-slot';
import { ApiFailure } from '../../../lib/api';
import { DesignFrame, useSay } from '../design-frame';

export function DocumentsPreview() {
  const say = useSay();
  return (
    <DesignFrame title={say('المستندات', 'Documents')}>
      <PageBody>
        <PageHeader
          title={say('مستندات السجل', 'Papers of a record')}
          description={say(
            'المكوّن اللي بيظهر في ملف العقار، وبعدين في الصفقة. مفيش ملف بيتفتح قبل ما يعدّي الفحص.',
            'What appears in the record of a property, and later of a deal. No file opens before its scan.',
          )}
        />
        <States />
      </PageBody>
    </DesignFrame>
  );
}

const DEMO: DocumentView = {
  id: '00000000-0000-4000-8000-0000000000d0',
  refNo: 'DEMO-DOC-2026-000018',
  kind: 'ownership',
  mediaType: 'application/pdf',
  size: 2_516_582,
  sha256: '0'.repeat(64),
  state: 'available',
  uploadedAt: '2026-12-29T09:20:00Z',
  uploadedBy: 'هدى تجربة',
  replacesId: null,
  replacedById: null,
};

function States() {
  const say = useSay();
  const paper = (state: DocumentView['state'], kind: DocumentKind): DocumentView => ({
    ...DEMO,
    state,
    kind,
  });
  const states: { kind: DocumentKind; document: DocumentView | null; step: Step }[] = [
    { kind: 'ownership', document: null, step: null },
    { kind: 'licence', document: null, step: { kind: 'sending', sent: 0.62 } },
    { kind: 'contract', document: paper('scanning', 'contract'), step: { kind: 'checking' } },
    { kind: 'payment_proof', document: paper('available', 'payment_proof'), step: null },
    { kind: 'ownership', document: paper('scanning', 'ownership'), step: null },
    { kind: 'licence', document: paper('infected', 'licence'), step: null },
    { kind: 'contract', document: paper('locked', 'contract'), step: null },
    {
      kind: 'payment_proof',
      document: null,
      step: { kind: 'failed', error: new ApiFailure('FILE_TYPE_REJECTED') },
    },
  ];
  return (
    <Panel flush title={say('كل الحالات', 'Every state')}>
      <Note>
        {say(
          'بيانات متألفة للعرض بس، والزراير هنا مش بتبعت حاجة.',
          'Invented data, only to look at. Nothing here is sent.',
        )}
      </Note>
      {/* Out of reach on purpose: a button that does nothing must not take the focus. */}
      <div inert>
        <Rows>
          {states.map((state) => (
            <DocumentCard key={`${state.kind}${state.document?.state}`} {...state} />
          ))}
        </Rows>
      </div>
    </Panel>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="max-w-prose px-4.5 pb-3 text-caption text-muted">{children}</p>
);
const Rows = ({ children }: { children: React.ReactNode }) => (
  <div className="divide-y divide-line border-t border-line">{children}</div>
);
