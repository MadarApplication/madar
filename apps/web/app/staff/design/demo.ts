import type { StaffMember, StaffRole } from '@madar/contracts';
import { NAV } from '../../components/staff-nav';
import type { Area } from '../../components/staff-view';

/**
 * Invented people and places, for the internal design pages only. This is the first person of the
 * list below. The permissions are not a real role's: they open every section, so that all show.
 */
export const DEMO_ME = {
  accountId: '00000000-0000-4000-8000-000000000000',
  refNo: 'DEMO-ACC-2026-000001',
  kind: 'staff' as const,
  name: 'سلمى تجربة',
  phone: '+201000000001',
  secondFactor: true,
  roles: ['executive'],
  areas: [],
  permissions: Object.fromEntries(
    NAV.flatMap((g) => g.items.flatMap((i) => i.needs)).map((p) => [p, 'all' as const]),
  ),
};

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const DEMO_AREAS: Area[] = [
  {
    id: id(901),
    code: '10th-of-ramadan',
    nameAr: 'العاشر من رمضان',
    industrial: true,
    commercial: false,
  },
  { id: id(902), code: 'nasr-city', nameAr: 'مدينة نصر', industrial: false, commercial: true },
  {
    id: id(903),
    code: 'fifth-settlement',
    nameAr: 'التجمع الخامس',
    industrial: true,
    commercial: true,
  },
];

const PEOPLE: [string, StaffRole[], number[], ('waiting' | 'former')?][] = [
  ['سلمى تجربة', ['executive'], []],
  ['كريم تجربة', ['executive'], []],
  ['هدى تجربة', ['coordinator'], []],
  ['عمرو تجربة', ['data_collector'], [0]],
  ['منى تجربة', ['sales'], [1, 2]],
  ['رامي تجربة', ['sales', 'data_collector'], [0]],
  ['يوسف تجربة', ['finance'], []],
  ['نهى تجربة', ['sales_manager'], []],
  ['طارق تجربة', ['sales'], [0]],
  ['دينا تجربة', ['system_reviewer'], []],
  ['حسام الدين عبد الرحمن تجربة', ['sales'], [2], 'waiting'],
  ['مريم تجربة', ['coordinator'], []],
  ['شريف تجربة', ['data_collector'], [0, 1, 2]],
  ['ليلى تجربة', ['sales'], [1]],
  ['آية تجربة', ['data_collector'], [2], 'waiting'],
  ['وائل تجربة', ['sales'], [0], 'former'],
];

export const DEMO_STAFF: StaffMember[] = PEOPLE.map(([name, roles, places, state], i) => ({
  id: id(i + 1),
  refNo: `DEMO-STF-2026-${String(i + 1).padStart(6, '0')}`,
  name,
  phone: `+2010000000${String(i + 1).padStart(2, '0')}`,
  active: state !== 'former',
  version: 1,
  isSelf: i === 0,
  hasLoggedIn: state === undefined,
  deactivatedAt: state === 'former' ? '2026-11-15T10:00:00+02:00' : null,
  roles,
  areas: places.map((p) => ({ id: DEMO_AREAS[p]!.id, nameAr: DEMO_AREAS[p]!.nameAr })),
}));
