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
  TOO_SHORT: 'اكتب تفاصيل أكتر',
  TOO_LONG: 'النص طويل زيادة',
  NUMBER_INVALID: 'اكتب رقم صحيح أكبر من صفر',
  COUNT_INVALID: 'اكتب عدد صحيح، أو صفر',
  PRICE_INVALID: 'اكتب السعر بالجنيه، أرقام بس',
  CHOICE_REQUIRED: 'اختار من القايمة',
  REASON_REQUIRED: 'اكتب السبب',
  PROPERTY_NAME: 'اكتب اسم يعرّف الفريق بالعقار',
  OWNER_NAME: 'اكتب اسم المالك',
  OWNER_INFORMED: 'لازم المالك يكون عارف إن رقمه معانا وليه',
  PART_NAME: 'اكتب الاسم',
  PART_NAME_TWICE: 'فيه جزء تاني بنفس الاسم',
  SALE_WHOLE: 'البيع للعقار كله بس',
  NO_PHONE: 'اكتب من غير رقم تليفون أو أي رقم طويل',
  PERSON_NAME: 'اكتب اسم المسؤول',
  DAYS_REQUIRED: 'اختار يوم واحد على الأقل',
  HOURS_ORDER: 'ساعة النهاية لازم تبقى بعد البداية',
  HOUR_REQUIRED: 'اكتب الساعة',
  DATE_REQUIRED: 'اكتب التاريخ',
  DATE_PAST: 'التاريخ ده فات',
} as const;
export type FieldMessage = keyof typeof FIELD_MESSAGES;

const keys = new Map(
  Object.entries(FIELD_MESSAGES).map(([key, text]) => [text as string, key as FieldMessage]),
);
export const fieldMessageOf = (text: string) => keys.get(text);
