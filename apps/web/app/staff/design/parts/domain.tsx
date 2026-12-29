'use client';
import {
  Button,
  Columns,
  CommissionLines,
  DisclosurePanel,
  EvidenceStrip,
  Panel,
  PropertyCard,
  PropertyDrawing,
  TwoPersonGate,
} from '@madar/ui';
import { useDealProofs } from '../demo-work';
import { useSay } from '../design-frame';

export function Domain() {
  const say = useSay();
  const proofs = useDealProofs()(4);
  const confirm = say('أكّد الإتمام', 'Confirm completion');
  return (
    <div className="flex flex-col gap-4">
      <Panel
        title={say('سلسلة الإثبات', 'The chain of proof')}
        aside={say(
          'الخط متصل بين إثباتين مسجلين بس',
          'The line is solid only between two recorded proofs',
        )}
      >
        <div className="pt-2">
          <EvidenceStrip links={proofs} />
        </div>
      </Panel>
      <Panel
        title={say('سطور العمولة', 'Commission lines')}
        aside={say(
          'الطرف اللي مالوش إثبات بيظهر، ومعاه السبب',
          'A party without proof is shown, with the reason',
        )}
        flush
      >
        <CommissionLines
          rows={[
            {
              party: say('المشتري', 'Buyer'),
              evidence: say('إقرار مكتمل', 'Complete acknowledgment'),
              status: {
                tone: 'warning',
                label: say('بانتظار الاعتماد', 'Waiting for approval'),
              },
              net: '62500000',
              vat: '0',
              gross: '62500000',
              collected: '0',
              remaining: '62500000',
            },
            {
              party: say('البائع', 'Seller'),
              noLineBecause: say(
                'موافقته كانت شفهية، ومفيش اتفاق ساري',
                'Agreed only by word of mouth. No agreement is in force',
              ),
            },
          ]}
        />
        <p className="border-t border-line px-4.5 py-3 text-caption text-muted">
          {say(
            'الضريبة صفر هنا لأن نسبتها لسه مستنية قرار المحاسب (D-04).',
            'Tax is zero here because its rate still waits for the accountant (D-04).',
          )}
        </p>
      </Panel>
      <Columns split="even">
        <Panel title={say('قاعدة الشخصين', 'The two-person rule')}>
          <h3 className="pb-2 text-caption text-muted">
            {say('اللي مايقدرش ياخد الخطوة', 'Someone who may not act')}
          </h3>
          <TwoPersonGate
            blockedBecause={say('أنت مسؤول الصفقة.', 'You are in charge of this deal.')}
            whoCan={say(
              'تأكيد الإتمام لازم من شخص تاني.',
              'Someone else has to confirm completion.',
            )}
          >
            <Button variant="primary">{confirm}</Button>
          </TwoPersonGate>
          <h3 className="pt-5 pb-2 text-caption text-muted">
            {say('اللي يقدر', 'Someone who may')}
          </h3>
          <TwoPersonGate blockedBecause={null} whoCan="">
            <Button variant="primary">{confirm}</Button>
          </TwoPersonGate>
        </Panel>
        <div lang="ar" dir="rtl">
          <DisclosurePanel
            rate="1.25%"
            payer="أنت كمشتري"
            base="قيمة العقد النهائية"
            dueWhen="بعد توقيع العقد وأول دفعة"
            vat="تتحدد بقرار المحاسب"
            example={{ pricePiastres: '5000000000', commissionPiastres: '62500000' }}
          />
        </div>
      </Columns>
      <Panel
        title={say('للموقع العام', 'For the public site')}
        aside={say(
          'عربي بس، ومفيش مكان لعنوان أو مالك',
          'Arabic only, with no place for an address or an owner',
        )}
      >
        <div lang="ar" dir="rtl" className="grid gap-4 pt-1 sm:grid-cols-2 lg:grid-cols-3">
          <PropertyCard
            href="#factory"
            title="مصنع بارتفاع 9 متر وكهرباء 500 ك.ف.أ"
            area="العاشر من رمضان"
            operation="sale"
            pricePiastres="5000000000"
            refNo="DEMO-L-2026-000021"
            specs={[
              { label: 'المساحة', value: '2,000 م²' },
              { label: 'البوابات', value: '2' },
            ]}
            image={<PropertyDrawing property={{ kind: 'factory', heightM: 9, gates: 2 }} />}
          />
          <PropertyCard
            href="#shop"
            title="محل بواجهة 6 متر"
            area="مدينة نصر"
            operation="rent"
            pricePiastres="4000000"
            refNo="DEMO-L-2026-000022"
            specs={[
              { label: 'المساحة', value: '85 م²' },
              { label: 'الدور', value: 'أرضي' },
            ]}
            image={<PropertyDrawing property={{ kind: 'shop', frontageM: 6 }} />}
          />
        </div>
      </Panel>
    </div>
  );
}
