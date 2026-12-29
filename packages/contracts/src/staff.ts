import { z } from 'zod';
import { FIELD_MESSAGES } from './messages';
import { STAFF_ROLES, type StaffRole } from './permissions';
import { egyptianMobile } from './phone';

/** The specification defines these roles per area, so they need at least one. */
export const AREA_ROLES: readonly StaffRole[] = ['sales', 'data_collector'];

const access = {
  name: z
    .string()
    .trim()
    .min(2, FIELD_MESSAGES.NAME_REQUIRED)
    .max(120, FIELD_MESSAGES.NAME_TOO_LONG),
  roles: z.array(z.enum(STAFF_ROLES)).min(1, FIELD_MESSAGES.ROLE_REQUIRED).max(STAFF_ROLES.length),
  areaIds: z.array(z.uuid()).max(100),
};
const hasNeededArea = (v: { roles: StaffRole[]; areaIds: string[] }) =>
  v.areaIds.length > 0 || !v.roles.some((r) => AREA_ROLES.includes(r));
const areaRule = {
  path: ['areaIds'],
  message: FIELD_MESSAGES.AREA_REQUIRED,
};

export const createStaffRequest = z
  .object({ phone: egyptianMobile, ...access })
  .refine(hasNeededArea, areaRule);
export const updateStaffRequest = z
  .object({ version: z.number().int().positive(), ...access })
  .refine(hasNeededArea, areaRule);

export const changeStaffPhoneRequest = z.object({
  version: z.number().int().positive(),
  phone: egyptianMobile,
});
/** Everything is given again, so that old powers and an old number never come back unseen. */
export const reopenStaffRequest = z
  .object({ version: z.number().int().positive(), phone: egyptianMobile, ...access })
  .refine(hasNeededArea, areaRule);

export const staffMember = z.object({
  id: z.uuid(),
  refNo: z.string(),
  name: z.string(),
  phone: z.string(),
  active: z.boolean(),
  /** Send it back with an edit. A stale value is refused. */
  version: z.number().int(),
  isSelf: z.boolean(),
  /** False until the first login, and again after an authenticator reset. */
  hasLoggedIn: z.boolean(),
  deactivatedAt: z.iso.datetime({ offset: true }).nullable(),
  roles: z.array(z.enum(STAFF_ROLES)),
  areas: z.array(z.object({ id: z.uuid(), nameAr: z.string() })),
});
export type StaffMember = z.infer<typeof staffMember>;
export const staffList = z.object({ staff: z.array(staffMember) });
export const staffChanged = z.object({ id: z.uuid() });
