import type {
  AckState,
  AreaKey,
  LogLine,
  OpenStage,
  Pair,
  PersonKey,
  PropertyType,
  Source,
  Stage,
  Viewing,
  ViewingState,
  WorkRequest,
} from './model';
import { PROPERTIES, propertyRef } from './properties';
import { at } from './time';

const property = (no: number) => PROPERTIES.find((p) => p.ref === propertyRef(no))!;

const FIRST_NAMES: Pair[] = [
  ['أحمد', 'Ahmed'],
  ['محمود', 'Mahmoud'],
  ['سارة', 'Sara'],
  ['خالد', 'Khaled'],
  ['مروة', 'Marwa'],
  ['إبراهيم', 'Ibrahim'],
  ['نورهان', 'Nourhan'],
  ['مصطفى', 'Mostafa'],
  ['هاني', 'Hany'],
  ['ياسمين', 'Yasmin'],
  ['عمر', 'Omar'],
  ['رانيا', 'Rania'],
  ['بيتر', 'Peter'],
  ['سامح', 'Sameh'],
  ['دعاء', 'Doaa'],
];

/** The places where the team meets a client before going to the property. */
export const MEETING_POINTS: Record<AreaKey, Pair[]> = {
  ramadan: [
    ['بوابة المنطقة الصناعية', 'Industrial zone gate'],
    ['محطة بنزين المدخل الرئيسي', 'Petrol station, main entrance'],
  ],
  fifth: [
    ['مدخل المول الرئيسي', 'Main mall entrance'],
    ['محطة بنزين أول التسعين', 'Petrol station, start of Road 90'],
  ],
  nasr: [
    ['قدام محطة المترو', 'Outside the metro station'],
    ['مدخل المول الرئيسي', 'Main mall entrance'],
  ],
};

/** One moment in a day for each request, so that the log does not repeat the same minute. */
const minute = (n: number) => String((n * 17) % 60).padStart(2, '0');

interface Seed {
  activity: Pair;
  area: AreaKey;
  stage: Stage;
  type: PropertyType;
  op: 'sale' | 'rent';
  size: number;
  pounds: number;
  property: number | null;
  source: Source;
  assignee: PersonKey | null;
  ack: AckState;
  /** Days ago. */
  created: number;
  qualified: number | null;
  contacted: number | null;
  followUp: number | null;
  lost?: Pair;
}

const refs = { LD: 402, RQ: 238 };
function build(seed: Seed, n: number): WorkRequest {
  const kind = seed.property === null ? 'RQ' : 'LD';
  refs[kind] -= 1;
  const [first, firstEn] = FIRST_NAMES[(n * 7) % FIRST_NAMES.length]!;
  return {
    ref: `DEMO-${kind}-2026-${String(refs[kind]).padStart(6, '0')}`,
    activity: seed.activity,
    client: [`${first} تجربة`, `${firstEn} Demo`],
    phone: `+201000000${String(100 + n)}`,
    op: seed.op,
    type: seed.type,
    area: seed.area,
    size: seed.size,
    budget: String(seed.pounds * 100),
    source: seed.source,
    property: seed.property === null ? null : propertyRef(seed.property),
    listingAt: seed.property === null ? null : at(-seed.created, `09:${minute(n)}`),
    stage: seed.stage,
    lostBecause: seed.lost ?? null,
    assignee: seed.assignee,
    ack: seed.ack,
    createdAt: at(-seed.created, `09:${minute(n)}`),
    qualifiedAt: seed.qualified === null ? null : at(-seed.qualified, `12:${minute(n + 1)}`),
    lastContactAt: seed.contacted === null ? null : at(-seed.contacted, `11:${minute(n + 2)}`),
    followUpAt: seed.followUp === null ? null : at(seed.followUp, '10:00'),
    log: story(seed, n),
  };
}

/** What happened to the request, newest first. */
function story(s: Seed, n: number): LogLine[] {
  const lines: LogLine[] = [
    {
      at: at(-s.created, `09:${minute(n)}`),
      by: null,
      text:
        s.property === null
          ? ['الطلب اتسجل', 'The request was recorded']
          : ['طلب معاينة على إعلان', 'A viewing was requested on a listing'],
    },
  ];
  const day = (d: number) => Math.min(d, s.created);
  if (s.assignee) {
    lines.push({
      at: at(-s.created, `09:${minute(n)}`),
      by: null,
      text: ['اتوزع حسب المنطقة', 'Assigned by area'],
    });
  }
  if (s.ack === 'complete') {
    lines.push({
      at: at(-s.created, `10:${minute(n + 4)}`),
      by: null,
      text: ['العميل أكّد الإقرار بكود الموبايل', 'The client acknowledged with a mobile code'],
    });
  }
  if (s.contacted !== null && s.qualified === null) {
    lines.push({
      at: at(-s.contacted, `11:${minute(n + 2)}`),
      by: s.assignee,
      text: [
        'مكالمة: محتاج يشوف الأول، وهيرد بعد ما يراجع شريكه.',
        'Call: wants to see it first, and will answer after asking a partner.',
      ],
    });
  }
  if (s.qualified !== null) {
    lines.push({
      at: at(-day(s.qualified), `12:${minute(n + 1)}`),
      by: 'hoda',
      text: [
        'اتأهل: الميزانية والمساحة مناسبين والنشاط واضح.',
        'Qualified: budget and size fit, and the activity is clear.',
      ],
    });
  }
  if (s.lost) {
    lines.push({ at: at(-(s.contacted ?? 0), '15:10'), by: s.assignee, text: s.lost });
  }
  return lines.sort((a, b) => b.at.localeCompare(a.at));
}

/* ---- the first three stages, from lists ---- */

const ACTIVITIES: Record<PropertyType, { of: Pair[]; size: number; rent: number; sale: number }> = {
  warehouse: {
    of: [
      ['تعبئة وتغليف', 'Packaging'],
      ['قطع غيار', 'Spare parts'],
      ['توزيع مبردات', 'Cold distribution'],
      ['مستلزمات فنادق', 'Hotel supplies'],
      ['موزع مياه', 'Water distributor'],
      ['مواد بناء', 'Building materials'],
      ['تجارة ورق', 'Paper trade'],
      ['تخزين متاجر أونلاين', 'Online-shop storage'],
      ['مستورد أجهزة', 'Appliance importer'],
      ['أعلاف', 'Animal feed'],
      ['كيماويات', 'Chemicals'],
      ['خردوات', 'Hardware'],
      ['أقمشة', 'Textiles'],
      ['مستلزمات مطاعم', 'Restaurant supplies'],
      ['زيوت وشحوم', 'Oils and greases'],
      ['مكتبات ومدارس', 'School supplies'],
      ['أخشاب', 'Timber'],
      ['أجهزة رياضية', 'Gym equipment'],
    ],
    size: 1200,
    rent: 60,
    sale: 9000,
  },
  factory: {
    of: [
      ['مصنع عصائر', 'Juice plant'],
      ['بلاستيك حقن', 'Injection moulding'],
      ['ملابس جاهزة', 'Garments'],
      ['خط مخبوزات', 'Baked-goods line'],
      ['تجميع لوحات كهربا', 'Switchboard assembly'],
      ['أعمال معادن', 'Metalwork'],
      ['منظفات', 'Detergents'],
      ['ألومنيوم', 'Aluminium'],
      ['علب كرتون', 'Carton boxes'],
      ['أعشاب وتوابل', 'Herbs and spices'],
      ['مراتب', 'Mattresses'],
      ['طلمبات مياه', 'Water pumps'],
      ['بلاط أسمنت', 'Cement tiles'],
    ],
    size: 1800,
    rent: 75,
    sale: 9500,
  },
  'industrial-land': {
    of: [
      ['محطة خرسانة', 'Concrete plant'],
      ['مجمع مخازن', 'Warehouse park'],
      ['جراج نقل تقيل', 'Truck depot'],
      ['مصنع طوب', 'Brick plant'],
    ],
    size: 6000,
    rent: 12,
    sale: 3900,
  },
  shop: {
    of: [
      ['مخبز آلي', 'Bakery'],
      ['صيدلية', 'Pharmacy'],
      ['معمل تحاليل', 'Medical lab'],
      ['محل موبايلات', 'Phone shop'],
      ['كافيه', 'Café'],
    ],
    size: 90,
    rent: 850,
    sale: 98_000,
  },
  showroom: {
    of: [
      ['معرض أثاث', 'Furniture'],
      ['سيراميك وأدوات صحية', 'Tiles and sanitary ware'],
      ['معرض إضاءة', 'Lighting'],
      ['معرض موتوسيكلات', 'Motorcycles'],
    ],
    size: 320,
    rent: 660,
    sale: 60_000,
  },
  'mall-unit': {
    of: [
      ['ألعاب أطفال', 'Toys'],
      ['ملابس رياضية', 'Sportswear'],
      ['حلويات', 'Confectionery'],
    ],
    size: 80,
    rent: 880,
    sale: 110_000,
  },
};

const WANTED: Record<AreaKey, PropertyType[]> = {
  ramadan: ['warehouse', 'factory', 'warehouse', 'industrial-land', 'factory'],
  fifth: ['warehouse', 'showroom', 'shop', 'mall-unit', 'factory'],
  nasr: ['shop', 'showroom', 'shop', 'mall-unit'],
};
const PLACES: Record<AreaKey, { new: number; contacted: number; qualified: number[] }> = {
  // The numbers of `qualified` are days ago, one for each request.
  ramadan: { new: 8, contacted: 10, qualified: [0, 1, 2, 3, 5, 9] },
  fifth: { new: 4, contacted: 5, qualified: [1, 4, 8] },
  nasr: { new: 2, contacted: 2, qualified: [2, 6] },
};
const TEAM: Record<AreaKey, PersonKey[]> = {
  ramadan: ['tarek', 'ramy'],
  fifth: ['mona'],
  nasr: ['laila'],
};
const UNASSIGNED: Record<AreaKey, number> = { ramadan: 3, fifth: 2, nasr: 0 };
const LATE: Record<AreaKey, { contacted: number; qualified: number }> = {
  ramadan: { contacted: 3, qualified: 1 },
  fifth: { contacted: 2, qualified: 1 },
  nasr: { contacted: 0, qualified: 0 },
};
const FORM_SOURCES: Source[] = ['form', 'whatsapp', 'phone', 'advert', 'form', 'referral'];

function early(): Seed[] {
  const seeds: Seed[] = [];
  const used: Partial<Record<PropertyType, number>> = {};
  for (const area of ['ramadan', 'fifth', 'nasr'] as const) {
    let inArea = 0;
    const add = (stage: OpenStage, i: number, qualified: number | null) => {
      const type = WANTED[area][inArea % WANTED[area].length]!;
      const nth = used[type] ?? 0;
      used[type] = nth + 1;
      const kind = ACTIVITIES[type];
      const published = PROPERTIES.filter(
        (p) => p.area === area && p.type === type && p.listing === 'published',
      );
      // Every third one came from a listing. The rest asked for something in general.
      const listed = inArea % 3 === 0 ? published[nth % Math.max(1, published.length)] : undefined;
      const op = listed?.op ?? (type === 'industrial-land' || nth % 5 === 3 ? 'sale' : 'rent');
      const size = listed?.size ?? Math.round((kind.size * (6 + ((nth * 3) % 9))) / 100) * 10;
      const late = stage !== 'new' && i < LATE[area][stage as 'contacted' | 'qualified'];
      const created =
        stage === 'new' ? i % 2 : stage === 'contacted' ? 2 + (i % 4) : 3 + (qualified ?? 0);
      seeds.push({
        activity: kind.of[nth % kind.of.length]!,
        area,
        stage,
        type,
        op,
        size,
        pounds: listed ? Number(listed.price) / 100 : Math.round((size * kind[op]) / 1000) * 1000,
        property: listed ? Number(listed.ref.slice(-3)) : null,
        source: listed ? 'listing' : FORM_SOURCES[inArea % FORM_SOURCES.length]!,
        assignee:
          stage === 'new' && i < UNASSIGNED[area] ? null : TEAM[area][inArea % TEAM[area].length]!,
        ack: !listed ? 'none' : stage === 'new' ? 'pending' : 'complete',
        created,
        qualified,
        contacted: stage === 'new' ? null : late ? Math.min(created, 4) : i % 2,
        followUp: late ? -1 - (i % 3) : stage === 'new' ? 0 : (i % 4) + (i % 2),
      });
      inArea += 1;
    };
    for (let i = 0; i < PLACES[area].new; i++) add('new', i, null);
    for (let i = 0; i < PLACES[area].contacted; i++) add('contacted', i, null);
    PLACES[area].qualified.forEach((days, i) => add('qualified', i, days));
  }
  return seeds;
}

/* ---- from the first viewing on, one by one ---- */

type Visit = [days: number, time: string, state: ViewingState, because?: Pair];
type Later = [
  activity: Pair,
  stage: Stage,
  property: number,
  assignee: PersonKey,
  ack: AckState,
  created: number,
  qualified: number,
  contacted: number,
  followUp: number | null,
  visits: Visit[],
  lost?: Pair,
];

const LATER: Later[] = [
  [
    ['أدوات كهربائية', 'Electrical goods'],
    'scheduled',
    7,
    'tarek',
    'complete',
    8,
    4,
    1,
    0,
    [[0, '11:30', 'scheduled']],
  ],
  [
    ['شركة شحن', 'Shipping company'],
    'scheduled',
    6,
    'ramy',
    'complete',
    9,
    5,
    2,
    -1,
    [[-1, '13:00', 'scheduled']],
  ],
  [
    ['صومعة غلال', 'Grain silo'],
    'scheduled',
    9,
    'tarek',
    'pending',
    6,
    5,
    1,
    1,
    [[2, '10:00', 'scheduled']],
  ],
  [
    ['معرض مطابخ', 'Kitchens'],
    'scheduled',
    17,
    'mona',
    'pending',
    3,
    2,
    0,
    0,
    [[0, '13:00', 'scheduled']],
  ],
  [
    ['عطور', 'Perfumes'],
    'scheduled',
    14,
    'mona',
    'complete',
    9,
    6,
    1,
    1,
    [[1, '12:00', 'scheduled']],
  ],
  [
    ['مستلزمات طبية', 'Medical supplies'],
    'scheduled',
    20,
    'mona',
    'complete',
    12,
    9,
    2,
    2,
    [[2, '14:30', 'scheduled']],
  ],
  [
    ['وحدات إضاءة', 'Light fittings'],
    'scheduled',
    16,
    'mona',
    'complete',
    13,
    10,
    1,
    4,
    [
      [-2, '16:00', 'cancelled', ['العميل طلب ميعاد تاني', 'The client asked for another time']],
      [5, '11:00', 'scheduled'],
    ],
  ],
  [
    ['براند ملابس', 'Fashion brand'],
    'scheduled',
    25,
    'laila',
    'complete',
    6,
    3,
    0,
    0,
    [[0, '16:15', 'scheduled']],
  ],

  [
    ['أثاث مكتبي', 'Office furniture'],
    'viewed',
    10,
    'ramy',
    'complete',
    11,
    8,
    1,
    1,
    [[-1, '11:00', 'attended']],
  ],
  [
    ['كرتون مضلّع', 'Corrugated board'],
    'viewed',
    7,
    'tarek',
    'complete',
    14,
    11,
    2,
    2,
    [[-3, '12:00', 'attended']],
  ],
  [
    ['كماليات سيارات', 'Car accessories'],
    'viewed',
    17,
    'mona',
    'complete',
    10,
    8,
    1,
    1,
    [[-2, '17:00', 'attended']],
  ],
  [
    ['أجهزة منزلية', 'Home appliances'],
    'viewed',
    27,
    'laila',
    'complete',
    9,
    8,
    0,
    2,
    [[-1, '18:00', 'attended']],
  ],

  [
    ['توزيع أغذية', 'Food distribution'],
    'negotiation',
    6,
    'ramy',
    'complete',
    19,
    15,
    0,
    1,
    [[-6, '12:30', 'attended']],
  ],
  [
    ['بصريات', 'Optician'],
    'negotiation',
    18,
    'mona',
    'complete',
    17,
    14,
    1,
    0,
    [[-3, '16:30', 'attended']],
  ],
  [
    ['شحن مبرد', 'Refrigerated freight'],
    'negotiation',
    20,
    'mona',
    'complete',
    21,
    18,
    1,
    2,
    [[-5, '13:30', 'attended']],
  ],

  [
    ['أغذية محفوظة', 'Canned food'],
    'deal',
    1,
    'tarek',
    'complete',
    56,
    53,
    2,
    3,
    [[-50, '11:00', 'attended']],
  ],
  [
    ['دهانات صناعية', 'Industrial paints'],
    'deal',
    8,
    'noha',
    'complete',
    34,
    31,
    1,
    2,
    [[-28, '12:00', 'attended']],
  ],
  [
    ['توزيع أدوية', 'Pharma distribution'],
    'deal',
    15,
    'mona',
    'complete',
    24,
    21,
    0,
    1,
    [[-16, '10:30', 'attended']],
  ],

  [
    ['بلاستيك تعبئة', 'Plastic packaging'],
    'won',
    3,
    'tarek',
    'complete',
    62,
    60,
    5,
    null,
    [[-55, '11:30', 'attended']],
  ],
  [
    ['أحذية', 'Footwear'],
    'won',
    21,
    'laila',
    'complete',
    57,
    55,
    12,
    null,
    [[-48, '17:00', 'attended']],
  ],
  [
    ['سيراميك', 'Ceramics'],
    'won',
    28,
    'ramy',
    'complete',
    60,
    58,
    26,
    null,
    [[-52, '12:00', 'attended']],
  ],
  [
    ['مجوهرات', 'Jewellery'],
    'won',
    29,
    'laila',
    'complete',
    54,
    51,
    20,
    null,
    [[-44, '18:00', 'attended']],
  ],

  [
    ['مصنع جبس', 'Gypsum plant'],
    'lost',
    9,
    'tarek',
    'complete',
    50,
    47,
    9,
    null,
    [[-41, '11:00', 'attended']],
    ['التمويل ماتوافقش عليه', 'The financing was refused'],
  ],
  [
    ['مستحضرات تجميل', 'Cosmetics'],
    'lost',
    14,
    'mona',
    'complete',
    45,
    42,
    15,
    null,
    [[-38, '15:00', 'attended']],
    ['المالك رجع في كلامه قبل العقد', 'The owner withdrew before the contract'],
  ],
  [
    ['مخزن مجمدات', 'Frozen-food store'],
    'lost',
    7,
    'tarek',
    'complete',
    16,
    13,
    4,
    null,
    [[-5, '11:00', 'attended']],
    ['السعر أعلى من ميزانيته', 'The price is above their budget'],
  ],
  [
    ['معرض سجاد', 'Carpets'],
    'lost',
    17,
    'mona',
    'complete',
    15,
    12,
    5,
    null,
    [[-6, '17:30', 'attended']],
    ['لقى مكان تاني', 'They found another place'],
  ],
];

function buildAll(): { requests: WorkRequest[]; viewings: Viewing[] } {
  const requests = early().map(build);
  const viewings: Viewing[] = [];
  LATER.forEach((row, i) => {
    const [
      activity,
      stage,
      no,
      assignee,
      ack,
      created,
      qualified,
      contacted,
      followUp,
      visits,
      lost,
    ] = row;
    const p = property(no);
    const request = build(
      {
        activity,
        area: p.area,
        stage,
        type: p.type,
        op: p.op,
        size: p.size,
        pounds: Math.round((Number(p.price) / 100) * (i % 2 ? 0.95 : 1)),
        property: no,
        source: i % 4 === 3 ? 'whatsapp' : 'listing',
        assignee,
        ack,
        created,
        qualified,
        contacted,
        followUp,
        ...(lost && { lost }),
      },
      requests.length,
    );
    for (const [days, time, state, because] of visits) {
      viewings.push({
        ref: '',
        request: request.ref,
        property: p.ref,
        at: at(days, time),
        by: assignee,
        meet: MEETING_POINTS[p.area][i % 2]!,
        state,
        cancelledBecause: because ?? null,
      });
      if (state === 'attended') {
        request.log.unshift({
          at: at(days, time),
          by: assignee,
          text: ['المعاينة تمت بكود الحضور', 'The viewing took place, with the attendance code'],
        });
      }
    }
    request.log.sort((a, b) => b.at.localeCompare(a.at));
    requests.push(request);
  });
  viewings
    .sort((a, b) => a.at.localeCompare(b.at))
    .forEach((v, i) => {
      v.ref = `DEMO-VW-2026-${String(60 + i).padStart(6, '0')}`;
    });
  return { requests, viewings };
}

export const { requests: REQUESTS, viewings: VIEWINGS } = buildAll();
/** The request of one row above, for the deals. */
export const requestFor = (activity: string) =>
  REQUESTS.find((r) => r.activity[1] === activity)!.ref;
