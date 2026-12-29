'use client';
import {
  Columns,
  DateText,
  EvidenceRing,
  KeyValues,
  Ltr,
  Money,
  Panel,
  type EvidenceLink,
} from '@madar/ui';
import { useEffect, useRef, useState } from 'react';
import { useSay } from '../design-frame';

type Pair = [ar: string, en: string];

/** A colour, what it is measured on, and its job. The class names are whole, so Tailwind sees them. */
const COLOURS: [fill: string, on: string, job: Pair][] = [
  ['bg-ink', 'bg-surface', ['النص الأساسي', 'Main text']],
  ['bg-muted', 'bg-surface', ['النص التانوي', 'Secondary text']],
  ['bg-control', 'bg-surface', ['حدود الخانات', 'Edges of fields']],
  ['bg-accent', 'bg-surface', ['العلامات والمدار', 'Marks and the ring']],
  ['bg-accent-text', 'bg-surface', ['اللينكات والمختار', 'Links and what is chosen']],
  ['bg-on-action', 'bg-action', ['الكلام على الزرار الأساسي', 'Text on the main button']],
  ['bg-on-frame', 'bg-frame', ['الكلام على الإطار', 'Text on the frame']],
  ['bg-on-frame-muted', 'bg-frame', ['التانوي على الإطار', 'Secondary on the frame']],
  ['bg-success', 'bg-success-tint', ['تمام', 'Done']],
  ['bg-warning', 'bg-warning-tint', ['مستني فعل', 'Waiting for someone']],
  ['bg-danger', 'bg-danger-tint', ['ممنوع أو متأخر', 'Blocked or late']],
  ['bg-info', 'bg-info-tint', ['شغال', 'In progress']],
];

const channels = (colour: string) =>
  (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number) as [number, number, number];
const luminance = (colour: string) => {
  const [r, g, b] = channels(colour).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const hex = (colour: string) =>
  `#${channels(colour)
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`.toUpperCase();

/** Measured from what the browser really painted, so it is right in either theme. */
function Swatch({ fill, on, job }: { fill: string; on: string; job: string }) {
  const outer = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState<{ hex: string; ratio: string } | null>(null);
  useEffect(() => {
    const measure = () => {
      if (!outer.current || !inner.current) return;
      const a = getComputedStyle(inner.current).backgroundColor;
      const b = getComputedStyle(outer.current).backgroundColor;
      const [x, y] = [luminance(a), luminance(b)];
      const ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      setSeen({ hex: hex(a), ratio: ratio.toFixed(2) });
    };
    const frame = requestAnimationFrame(measure);
    const themes = new MutationObserver(measure);
    themes.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    return () => {
      cancelAnimationFrame(frame);
      themes.disconnect();
    };
  }, []);
  return (
    <li className="flex items-center gap-3">
      <span
        ref={outer}
        className={`grid size-11 shrink-0 place-items-center rounded-control ring-1 ring-line-strong ring-inset ${on}`}
      >
        <span ref={inner} className={`size-6 rounded-full ${fill}`} />
      </span>
      <span className="min-w-0">
        <span className="block">{job}</span>
        <Ltr className="text-caption text-muted">{seen ? `${seen.hex} · ${seen.ratio}` : ' '}</Ltr>
      </span>
    </li>
  );
}

const TYPE: [classes: string, sample: Pair, spec: string][] = [
  [
    'text-display font-semibold',
    ['عقارات الشغل الموثقة', 'Verified business property'],
    '30/44 · 600',
  ],
  ['text-title font-semibold', ['عنوان صفحة', 'Page title'], '20/32 · 600'],
  ['text-lead font-semibold', ['اسم سجل أو نافذة', 'A record or a window'], '17/28 · 600'],
  ['text-section font-semibold', ['عنوان قسم', 'Section title'], '15/24 · 600'],
  [
    'text-body',
    ['النص العادي في الجداول والنماذج', 'Ordinary text in tables and forms'],
    '14/24 · 400',
  ],
  [
    'text-caption text-muted',
    ['بيانات مساعدة، وده أصغر مقاس', 'Helping details, the smallest size'],
    '13/20 · 400',
  ],
];

const MOTION: [Pair, string, Pair][] = [
  [['زرار وتلميح وقايمة', 'Button, tooltip, menu'], '150', ['رد على الإيد', 'Answers the hand']],
  [['محتوى ونافذة ورسالة', 'Content, dialog, toast'], '200', ['يورّي الجديد', 'Shows what is new']],
  [['درج ولوحة ومدار', 'Drawer, panel, ring'], '240', ['يورّي جه منين', 'Shows where it came from']],
];

const RINGS: [done: number, Pair][] = [
  [0, ['لسه', 'Not started']],
  [2, ['ناقص', 'Incomplete']],
  [5, ['باقي واحد', 'One left']],
  [6, ['كامل', 'Complete']],
];

export function Foundations() {
  const say = useSay();
  const proofs = (done: number): EvidenceLink[] =>
    Array.from({ length: 6 }, (_, i) => ({
      id: String(i),
      label: say(`إثبات ${i + 1}`, `proof ${i + 1}`),
      state: i < done ? 'proven' : i === done ? 'next' : 'missing',
    }));
  return (
    <div className="flex flex-col gap-4">
      <Panel
        title={say('الألوان', 'Colours')}
        aside={say(
          'الرقم التاني تباين متقاس دلوقتي. النص 4.5 على الأقل، والعلامات 3.',
          'The second number is the contrast, measured now. Text needs 4.5 and marks need 3.',
        )}
      >
        <ul className="grid grid-cols-2 gap-x-6 gap-y-4 pt-2 md:grid-cols-3 lg:grid-cols-4">
          {COLOURS.map(([fill, on, job]) => (
            <Swatch key={fill} fill={fill} on={on} job={say(...job)} />
          ))}
        </ul>
      </Panel>
      <Columns split="even">
        <Panel title={say('الخط', 'Type')} aside={<Ltr>IBM Plex Sans Arabic · Inter</Ltr>} flush>
          <ul className="px-4.5 pb-2">
            {TYPE.map(([classes, sample, spec]) => (
              <li
                key={classes}
                className="flex items-baseline justify-between gap-5 border-t border-line py-2.5"
              >
                <span className={`min-w-0 ${classes}`}>{say(...sample)}</span>
                <Ltr className="shrink-0 text-caption text-muted">{spec}</Ltr>
              </li>
            ))}
            <li className="flex items-baseline justify-between gap-5 border-t border-line py-2.5">
              <Money piastres="71250000" className="text-figure font-semibold" />
              <Ltr className="shrink-0 text-caption text-muted">26/34 · 600</Ltr>
            </li>
          </ul>
        </Panel>
        <div className="flex flex-col gap-4">
          <Panel title={say('المدار: الإثباتات في علامة واحدة', 'The orbit: proof in one mark')}>
            <ul className="flex flex-wrap justify-between gap-4 pt-2">
              {RINGS.map(([done, label]) => (
                <li key={done} className="flex flex-col items-center gap-2 text-caption text-muted">
                  <EvidenceRing links={proofs(done)} size="large" />
                  {say(...label)}
                </li>
              ))}
            </ul>
            <p className="pt-4 text-caption text-muted">
              {say(
                'كل قوس إثبات مسجّل، والنقطة مكان الملف دلوقتي. جنبها دايمًا رقم مكتوب.',
                'Each arc is a recorded proof, and the dot is where the record stands. The count is always written too.',
              )}
            </p>
          </Panel>
          <Panel title={say('الكلام المختلط', 'Mixed text')}>
            <KeyValues
              items={[
                { label: say('رقم مرجعي', 'Reference'), value: <Ltr>DEMO-L-2026-000101</Ltr> },
                { label: say('موبايل', 'Mobile'), value: <Ltr>+20 100 000 0001</Ltr> },
                { label: say('مبلغ بقروش', 'With piastres'), value: <Money piastres="1041675" /> },
                {
                  label: say('تاريخ ووقت', 'Date and time'),
                  value: <DateText value="2026-12-28T09:30:00Z" as="time" />,
                },
              ]}
            />
          </Panel>
        </div>
      </Columns>
      <Columns split="even">
        <Panel title={say('الحركة', 'Motion')}>
          <KeyValues
            items={MOTION.map(([what, ms, why]) => ({
              label: say(...what),
              value: (
                <>
                  <span className="font-normal text-muted">{say(...why)}</span>{' '}
                  <span className="tabular">{say(`${ms} مللي ثانية`, `${ms} ms`)}</span>
                </>
              ),
            }))}
          />
          <p className="pt-3 text-caption text-muted">
            {say(
              'مفيش ارتداد ولا حاجة بتلف غير التحميل. واللي قافل الحركة على جهازه مش هيشوف حركة خالص.',
              'Nothing bounces, and nothing repeats except loading. Reduced motion turns all of it off.',
            )}
          </p>
        </Panel>
        <Panel title={say('الحواف والمسافات', 'Corners and spacing')}>
          <ul className="flex flex-wrap gap-5 pt-1 text-caption text-muted">
            {(
              [
                ['rounded-control', 6, ['خانات', 'Fields']],
                ['rounded-panel', 8, ['لوحات', 'Panels']],
                ['rounded-sheet', 10, ['نوافذ', 'Dialogs']],
                ['rounded-phone', 12, ['موبايل', 'Phones']],
              ] as [string, number, Pair][]
            ).map(([shape, size, name]) => (
              <li key={shape} className="flex flex-col items-center gap-1.5">
                <span className={`size-14 border border-control bg-sunken ${shape}`} />
                <span>
                  {say(...name)} <span className="tabular">{size}</span>
                </span>
              </li>
            ))}
          </ul>
          <ul className="flex flex-wrap items-end gap-3 pt-5 text-caption text-muted">
            {[4, 8, 12, 16, 24, 32, 48].map((size) => (
              <li key={size} className="flex flex-col items-center gap-1.5">
                <span
                  className="bg-accent-tint ring-1 ring-accent"
                  style={{ width: size, height: size }}
                />
                <span className="tabular">{size}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </Columns>
    </div>
  );
}
