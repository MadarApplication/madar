'use client';
import {
  Avatar,
  Breadcrumbs,
  Button,
  Checkbox,
  CheckboxGroup,
  CodeField,
  Columns,
  Dialog,
  Drawer,
  DrawerForm,
  EmptyState,
  ErrorState,
  FilterChip,
  IconButton,
  KeyValues,
  Loading,
  Menu,
  MenuItem,
  MenuSeparator,
  Money,
  Notice,
  OfflineBanner,
  Pagination,
  Panel,
  PermissionState,
  PhoneField,
  SearchField,
  Segmented,
  SelectField,
  Skeleton,
  StatusTag,
  Tabs,
  TextField,
  useToast,
  WeekStrip,
} from '@madar/ui';
import { Copy, Ellipsis, PencilLine, Plus, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useSay } from '../design-frame';

const Specimen = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-2 border-t border-line py-3.5 first:border-t-0 first:pt-1 last:pb-0">
    <h3 className="text-caption text-muted">{label}</h3>
    {children}
  </div>
);
const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-2">{children}</div>
);

export function Controls() {
  return (
    <div className="flex flex-col gap-4">
      <Columns split="even">
        <Buttons />
        <Windows />
      </Columns>
      <Fields />
      <Columns split="even">
        <Moving />
        <Status />
      </Columns>
      <Nothing />
    </div>
  );
}

function Buttons() {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  return (
    <Panel title={say('الزراير', 'Buttons')}>
      <Specimen label={say('الأنواع: أساسي واحد بس في الشاشة', 'Kinds: one main button in a view')}>
        <Row>
          <Button variant="primary">
            <Plus aria-hidden />
            {say('ضيف موظف', 'Add person')}
          </Button>
          <Button>{say('رجوع', 'Back')}</Button>
          <Button variant="quiet">{say('غيّر الرقم', 'Change number')}</Button>
          <Button variant="danger">{say('وقّف الحساب', 'Deactivate')}</Button>
        </Row>
      </Specimen>
      <Specimen label={say('مشغول ومقفول', 'Busy and off')}>
        <Row>
          <Button
            loading={busy}
            onClick={() => {
              setBusy(true);
              setTimeout(() => setBusy(false), 1500);
            }}
          >
            {say('جرّب الانتظار', 'Try the wait')}
          </Button>
          <Button variant="primary" loading>
            {say('احفظ', 'Save')}
          </Button>
          <Button disabled>{say('مقفول', 'Off')}</Button>
        </Row>
      </Specimen>
      <Specimen label={say('صغير، وأيقونة باسمها', 'Small, and an icon with its name')}>
        <Row>
          <Button size="sm">{say('السابق', 'Previous')}</Button>
          <Button size="sm">{say('التالي', 'Next')}</Button>
          <IconButton label={say('تعديل', 'Edit')}>
            <PencilLine aria-hidden />
          </IconButton>
          <Menu
            trigger={
              <Button size="icon" variant="quiet" aria-label={say('إجراءات', 'Actions')}>
                <Ellipsis aria-hidden />
              </Button>
            }
          >
            <MenuItem icon={PencilLine} onSelect={() => undefined}>
              {say('عدّل', 'Edit')}
            </MenuItem>
            <MenuItem icon={Copy} onSelect={() => undefined}>
              {say('انسخ', 'Copy')}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              icon={Trash2}
              onSelect={() => undefined}
              disabledBecause={say('مش من صلاحياتك', 'Outside your permissions')}
            >
              {say('امسح', 'Delete')}
            </MenuItem>
          </Menu>
        </Row>
      </Specimen>
    </Panel>
  );
}

function Windows() {
  const say = useSay();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  return (
    <Panel title={say('النوافذ', 'Windows')}>
      <Specimen
        label={say(
          'تأكيد مالي: بيكرر الطرف والمبلغ والنسخة، والزرار بيقول الفعل نفسه',
          'Approving money repeats the party, the amount and the version, and the button says the act',
        )}
      >
        <Row>
          <Dialog
            title={say('اعتماد عمولة المشتري', 'Approve the buyer’s commission')}
            description={say(
              'الاعتماد بيتسجل باسمك، وعلى نسخة العقد دي بس.',
              'It is recorded in your name, for this contract version only.',
            )}
            trigger={<Button>{say('افتح تأكيد', 'Open a confirmation')}</Button>}
            footer={
              <Button variant="primary">
                {say('اعتماد', 'Approve')} <Money piastres="62500000" />
              </Button>
            }
          >
            <KeyValues
              items={[
                { label: say('الطرف', 'Party'), value: say('المشتري', 'Buyer') },
                { label: say('العمولة', 'Commission'), value: <Money piastres="62500000" /> },
                { label: say('نسخة العقد', 'Contract version'), value: '2' },
                {
                  label: say('قيمة العقد', 'Contract value'),
                  value: <Money piastres="5000000000" />,
                },
              ]}
            />
            <div className="border-t border-line pt-2">
              <Checkbox
                label={say(
                  'اتأكدت إن العقد اتوقّع في جلسة بإدارة مدار',
                  'I checked that the contract was signed in a session run by Madar',
                )}
              />
              <Checkbox
                label={say(
                  'اتأكدت إن بند العمولة موجود في العقد',
                  'I checked that the commission clause is in the contract',
                )}
              />
            </div>
          </Dialog>
        </Row>
      </Specimen>
      <Specimen
        label={say(
          'درج النماذج: اكتب حاجة واقفل، هيسألك الأول',
          'Form drawer: type something, then close it. It asks first',
        )}
      >
        <Row>
          <Button
            onClick={() => {
              setName('');
              setOpen(true);
            }}
          >
            {say('افتح نموذج', 'Open a form')}
          </Button>
        </Row>
        <Drawer open={open} onOpenChange={setOpen} title={say('منطقة جديدة', 'New area')}>
          <DrawerForm
            dirty={name !== ''}
            onSubmit={(event) => {
              event.preventDefault();
              setOpen(false);
              toast(
                say('اتحفظت. دي تجربة، ومفيش حاجة اتسجلت.', 'Saved. A demo: nothing was recorded.'),
              );
            }}
            footer={
              <Button type="submit" variant="primary">
                {say('احفظ', 'Save')}
              </Button>
            }
          >
            <TextField
              label={say('الاسم', 'Name')}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </DrawerForm>
        </Drawer>
      </Specimen>
      <Specimen
        label={say(
          'رسالة بعد ما الفعل ينجح، ومش بتقفل حاجة',
          'A message after an act worked. It blocks nothing',
        )}
      >
        <Row>
          <Button onClick={() => toast(say('حفظنا التعديل', 'The change is saved'))}>
            {say('ورّيني رسالة', 'Show a message')}
          </Button>
        </Row>
      </Specimen>
    </Panel>
  );
}

function Fields() {
  const say = useSay();
  const agree = say('موافق على سياسة الخصوصية', 'I agree to the privacy policy');
  return (
    <Panel title={say('الخانات', 'Fields')}>
      <div className="grid items-start gap-x-6 gap-y-5 pt-1 md:grid-cols-2 lg:grid-cols-3">
        <TextField
          label={say('اسم العقار', 'Property name')}
          hint={say('اسم داخلي، مش بيظهر للعميل', 'Internal. Customers never see it')}
          defaultValue={say('مخزن بضلفتين', 'Warehouse with two gates')}
        />
        <TextField
          label={say('المساحة م²', 'Size in m²')}
          hint={say('من الرخصة أو العقد', 'From the licence or the contract')}
          defaultValue="0"
          error={say('المساحة لازم تكون أكبر من صفر', 'The size must be more than zero')}
        />
        <TextField
          label={say('خانة مقفولة', 'Turned off')}
          hint={say('ثابتة من وقت الصفقة', 'Fixed since the deal')}
          defaultValue="1.25%"
          disabled
        />
        <SelectField
          label={say('نوع العقار', 'Property type')}
          options={[
            { value: 'factory', label: say('مصنع', 'Factory') },
            { value: 'shop', label: say('محل', 'Shop') },
          ]}
        />
        <PhoneField label={say('رقم الموبايل', 'Mobile number')} />
        <CodeField label={say('الكود', 'Code')} defaultValue="482913" />
        <CheckboxGroup
          label={say('المناطق', 'Areas')}
          options={[
            { value: 'a', label: say('العاشر من رمضان', '10th of Ramadan') },
            {
              value: 'b',
              label: say('مدينة نصر', 'Nasr City'),
              hint: say('تجاري بس', 'Commercial only'),
            },
          ]}
          name="demo-areas"
          defaultValue={undefined}
        />
        <div>
          <Checkbox label={agree} defaultChecked />
          <Checkbox
            label={agree}
            error={say('لازم توافق عشان نقدر نحفظ رقمك', 'We need this before saving your number')}
          />
        </div>
      </div>
    </Panel>
  );
}

function Moving() {
  const say = useSay();
  const [view, setView] = useState<'list' | 'board'>('list');
  const [areas, setAreas] = useState<string[]>(['a']);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('proofs');
  const [page, setPage] = useState(1);
  const [day, setDay] = useState(3);
  return (
    <Panel title={say('التنقل والفلاتر', 'Moving and filtering')}>
      <Specimen label={say('مسار الصفحة', 'Path to the page')}>
        <Breadcrumbs
          label={say('مثال لمسار', 'Example of a path')}
          items={[
            { label: say('العقارات', 'Properties'), href: '#path' },
            { label: say('مصنع في العاشر', 'Factory in 10th of Ramadan') },
          ]}
        />
      </Specimen>
      <Specimen
        label={say('بحث وفلتر وشكلين لنفس القايمة', 'Search, a filter, and two views of one list')}
      >
        <Row>
          <Segmented
            label={say('الشكل', 'View')}
            value={view}
            options={[
              { value: 'list', label: say('قايمة', 'List') },
              { value: 'board', label: say('لوحة', 'Board') },
            ]}
            onChange={setView}
          />
          <FilterChip
            label={say('المنطقة', 'Area')}
            options={[
              { value: 'a', label: say('مدينة نصر', 'Nasr City') },
              { value: 'b', label: say('التجمع الخامس', 'Fifth Settlement') },
            ]}
            value={areas}
            onChange={setAreas}
          />
          <SearchField
            label={say('دوّر في القايمة', 'Search the list')}
            value={search}
            onChange={setSearch}
          />
        </Row>
      </Specimen>
      <Specimen label={say('أجزاء سجل واحد', 'Parts of one record')}>
        <Tabs
          label={say('أجزاء السجل', 'Parts of the record')}
          value={tab}
          onChange={setTab}
          tabs={[
            {
              value: 'proofs',
              label: say('الإثباتات', 'Proofs'),
              count: 4,
              content: <p>{say('أربع إثباتات مسجلة.', 'Four recorded proofs.')}</p>,
            },
            {
              value: 'log',
              label: say('السجل', 'Log'),
              content: (
                <p>{say('كل اللي حصل، الأحدث الأول.', 'All that happened, newest first.')}</p>
              ),
            },
          ]}
        />
      </Specimen>
      <Specimen label={say('أيام الأسبوع', 'The days of a week')}>
        <WeekStrip
          label={say('أيام الأسبوع', 'The days of a week')}
          value={day}
          onChange={setDay}
          days={[2, 2, 3, 3, 1, 2, 0].map((count, i) => ({
            date: `2026-12-${String(26 + i).padStart(2, '0')}T10:00:00Z`.replace(
              '2026-12-32',
              '2027-01-01',
            ),
            count,
            today: i === 3,
            countText: say(`${count} معاينات`, `${count} viewings`),
            ...(i === 2 && { alert: say('فيه حضور ما اتسجلش', 'Attendance is missing') }),
          }))}
        />
      </Specimen>
      <Specimen label={say('صفحات القايمة', 'Pages of a list')}>
        <div className="-mx-3.5">
          <Pagination page={page} pageSize={10} total={34} onPage={setPage} />
        </div>
      </Specimen>
    </Panel>
  );
}

function Status() {
  const say = useSay();
  return (
    <Panel title={say('الحالات والرسايل', 'Status and messages')}>
      <Specimen
        label={say(
          'أيقونة وكلمة ولون، مش لون بس',
          'An icon, a word and a colour. Never colour alone',
        )}
      >
        <Row>
          <StatusTag tone="success">{say('موثق', 'Verified')}</StatusTag>
          <StatusTag tone="info">{say('قيد التوثيق', 'Being verified')}</StatusTag>
          <StatusTag tone="warning">{say('بانتظار الاعتماد', 'Waiting for approval')}</StatusTag>
          <StatusTag tone="danger">{say('متأخرة', 'Late')}</StatusTag>
          <StatusTag tone="neutral">{say('مسودة', 'Draft')}</StatusTag>
        </Row>
      </Specimen>
      <Specimen label={say('رسايل جوه الصفحة', 'Messages inside the page')}>
        <Notice
          tone="warning"
          title={say('العقد اتغيّر وانت فاتح الصفحة', 'The contract changed while you were here')}
        >
          {say(
            'اترفعت نسخة 3. اللي كتبته لسه موجود.',
            'Version 3 was uploaded. What you wrote is still here.',
          )}
        </Notice>
        <Notice
          tone="danger"
          title={say('المبلغ أكبر من المتبقي', 'The amount is more than what is left')}
        />
        <Notice tone="info" title={say('الصور لسه بتترفع', 'The photos are still uploading')} />
      </Specimen>
      <Specimen label={say('شخص', 'A person')}>
        <Row>
          <Avatar name={say('منى', 'Mona')} />
          <span className="font-medium">{say('منى تجربة', 'Mona Demo')}</span>
          <Avatar name={say('طارق', 'Tarek')} small />
          <span>{say('طارق تجربة', 'Tarek Demo')}</span>
        </Row>
      </Specimen>
    </Panel>
  );
}

function Nothing() {
  const say = useSay();
  return (
    <Panel title={say('لما مفيش حاجة تتعرض', 'When there is nothing to show')} flush>
      <OfflineBanner />
      <div className="grid divide-line max-md:divide-y md:grid-cols-2 md:gap-px md:bg-line md:*:bg-surface">
        <div>
          <EmptyState
            title={say('مفيش متابعات متأخرة', 'No late follow-ups')}
            action={<Button>{say('شوف كل المتابعات', 'See all follow-ups')}</Button>}
          >
            {say('كل حاجة في ميعادها.', 'Everything is on time.')}
          </EmptyState>
        </div>
        <div>
          <ErrorState
            message={say(
              'حصلت مشكلة عندنا، جرّب تاني',
              'Something went wrong on our side. Try again',
            )}
            requestId="DEMO-6dc168d5"
            onRetry={() => undefined}
          />
        </div>
        <div>
          <PermissionState who={say('الإدارة العليا', 'Top management')} />
        </div>
        <Loading className="flex flex-col gap-3 p-6">
          <p className="text-caption text-muted">
            {say('تحميل، بنفس شكل اللي جاي', 'Loading, in the shape of what is coming')}
          </p>
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-3/4" />
        </Loading>
      </div>
    </Panel>
  );
}
