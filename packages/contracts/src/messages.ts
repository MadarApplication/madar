/**
 * What a person reads beside a field. The text travels as it is, in forms and in the API's
 * `fields`. A screen in another language finds the key by the text and shows its own words.
 */
export const FIELD_MESSAGES = {
  NAME_REQUIRED: 'اكتب اسم الموظف',
  NAME_TOO_LONG: 'الاسم طويل زيادة',
  ROLE_REQUIRED: 'اختار دور واحد على الأقل',
  AREA_REQUIRED: 'المبيعات وجامع البيانات لازم يبقى ليهم منطقة واحدة على الأقل',
  PHONE_INVALID: 'اكتب رقم موبايل مصري صحيح، زي 01012345678',
  CODE_INVALID: 'الكود 6 أرقام',
} as const;
export type FieldMessage = keyof typeof FIELD_MESSAGES;

const keys = new Map(
  Object.entries(FIELD_MESSAGES).map(([key, text]) => [text as string, key as FieldMessage]),
);
export const fieldMessageOf = (text: string) => keys.get(text);
