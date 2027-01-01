import { z } from 'zod';

/**
 * Stable codes and what the user reads. Screens show `message` and decide by `code`.
 * The HTTP status lives here too, so one code can never map to two statuses.
 */
export const ERRORS = {
  BAD_REQUEST: { status: 400, message: 'الطلب مش مكتوب صح' },
  UNAUTHENTICATED: { status: 401, message: 'سجّل دخولك الأول' },
  SESSION_EXPIRED: { status: 401, message: 'الجلسة انتهت، سجّل دخولك تاني' },
  FORBIDDEN: { status: 403, message: 'مالكش صلاحية تعمل ده' },
  SECOND_FACTOR_REQUIRED: { status: 403, message: 'اكتب كود تطبيق المصادقة الأول' },
  SELF_CHANGE: { status: 403, message: 'ماينفعش تغيّر حسابك بنفسك، لازم حد تاني من الإدارة العليا' },
  ORIGIN_REJECTED: { status: 403, message: 'الطلب جاي من مكان غير مسموح' },
  REVIEWER_IS_ADDER: { status: 403, message: 'إنت اللي ضفت العقار ده، فلازم حد تاني يراجعه' },
  REVIEWER_IS_EDITOR: {
    status: 403,
    message: 'إنت عدّلت بيانات العقار ده أو رفعت ورقه، فلازم حد تاني يراجعه',
  },
  SAME_REVIEWER: {
    status: 403,
    message: 'إنت اللي عملت المراجعة الأولى، فلازم حد تاني يعمل التانية',
  },
  TWO_PERSON_RULE: { status: 403, message: 'لازم حد تاني هو اللي يوافق' },
  NOT_FOUND: { status: 404, message: 'مش موجود' },
  PHONE_IN_USE: {
    status: 409,
    message: 'الرقم ده مسجّل قبل كده. الموظف محتاج رقم شغل مالوش حساب على مدار',
  },
  STALE_VERSION: { status: 409, message: 'حد تاني عدّل البيانات دي. راجعها وعدّل تاني' },
  STAFF_INACTIVE: { status: 409, message: 'حساب الموظف ده موقوف' },
  STAFF_ACTIVE: { status: 409, message: 'حساب الموظف ده شغال بالفعل' },
  STAFF_HAS_OPEN_WORK: { status: 409, message: 'حوّل طلباته وصفقاته المفتوحة لحد تاني الأول' },
  DISCLOSURE_CHANGED: {
    status: 409,
    message: 'بيانات العمولة اتغيرت. اقراها تاني قبل ما تبعت',
  },
  LEAD_CLOSED: { status: 409, message: 'الطلب ده اتقفل' },
  LEAD_WRONG_STAGE: { status: 409, message: 'الطلب مش في المرحلة اللي تسمح بده' },
  VIEWING_STILL_OPEN: { status: 409, message: 'فيه معاينة لسه مفتوحة. سجّل حضورها أو الغيها الأول' },
  PROPERTY_SOLD: { status: 409, message: 'العقار ده اتباع، وسجله اتقفل' },
  VALUE_NOT_REVIEWED: { status: 422, message: 'أكد إنك راجعت القيمة على العقد' },
  CONTRACT_MISSING: { status: 409, message: 'ناقص العقد' },
  CONTRACT_CHANGED: { status: 409, message: 'فيه نسخة أحدث من العقد، راجعها الأول' },
  PAYMENT_PROOF_MISSING: { status: 409, message: 'ناقص إثبات أول دفعة' },
  CONFIRMATIONS_MISSING: { status: 422, message: 'أكد الجلسة وبند العمولة الأول' },
  FINANCE_AVAILABLE: { status: 403, message: 'فيه موظف مالية متاح، وده شغله' },
  LINE_NOT_READY: { status: 409, message: 'سطر العمولة مش في حالة تسمح بده' },
  SETTLEMENT_NEEDED: { status: 409, message: 'السطر مستني قرار تسوية من الإدارة العليا' },
  VAT_MISSING: { status: 409, message: 'نسبة الضريبة لسه متحددتش' },
  PRIOR_KNOWLEDGE_OPEN: { status: 409, message: 'فيه معرفة مسبقة مستنية قرار' },
  AMOUNT_OUT_OF_RANGE: { status: 422, message: 'المبلغ لازم يكون أكبر من صفر ومايزيدش عن المتبقي' },
  ALREADY_REVERSED: { status: 409, message: 'القيد ده اتعكس قبل كده' },
  REQUEST_OPEN: { status: 409, message: 'فيه طلب عكس مستني قرار' },
  ALREADY_REQUESTED: { status: 409, message: 'فيه طلب بنفس الحاجة، مستني مراجعة أو متقبل' },
  ERASURE_BLOCKED: { status: 409, message: 'فيه شغل مفتوح مع الشخص ده، مينفعش يتمسح دلوقتي' },
  PAPERS_MISSING: { status: 409, message: 'ناقص ورق سليم عشان الطلب يتقبل' },
  REQUEST_DECIDED: { status: 409, message: 'الطلب ده اتاخد فيه قرار خلاص' },
  COMPONENT_LOCKED: { status: 409, message: 'فيه جزء من العقار محجوز بصفقة' },
  AGREEMENT_USED: { status: 409, message: 'الاتفاق ده اتعملت منه صفقة قبل كده' },
  INVALID_TRANSITION: { status: 409, message: 'الصفقة مش في مرحلة تسمح بده' },
  CANNOT_RUN_DEALS: {
    status: 422,
    message: 'عنده صفقات جارية. اختار مدير مبيعات أو موظف مبيعات',
  },
  HAS_ENTITLEMENT: { status: 409, message: 'الصفقة عليها استحقاق، ومحتاجة قرار تسوية' },
  ACK_PENDING: { status: 409, message: 'الحضور مقفول لحد ما إقرار العميل يكتمل' },
  VIEWING_NOT_OPEN: { status: 409, message: 'المعاينة دي اتسجلت أو اتلغت' },
  VIEWING_NOT_TODAY: { status: 409, message: 'تسجيل الحضور بيفتح يوم المعاينة' },
  VIEWING_CODE_WRONG: { status: 422, message: 'كود الحضور غلط' },
  VIEWING_CODE_LOCKED: {
    status: 429,
    message: 'الكود اتقفل بعد محاولات غلط. غيّر الميعاد عشان يتبعت كود جديد',
  },
  CLIENT_HAS_LEAD: { status: 409, message: 'العميل له طلب تاني على نفس العقار. كمّل من الطلب ده' },
  OWNER_NUMBER_KNOWN: {
    status: 409,
    message: 'رقم المالك ده مستني في ترشيح أو إعلان. مدير المبيعات يقدر يشوفه ويكمّله',
  },
  RATE_LIMITED: { status: 429, message: 'بعت طلبات كتير. جرّب بعد شوية' },
  KEY_REUSED: { status: 409, message: 'أول محاولة وصلت واتسجلت. افتحها من القايمة وعدّل فيها' },
  PROPERTY_LOCKED: {
    status: 409,
    message: 'بيانات العقار مقفولة دلوقتي. افتحه للتعديل الأول، والمراجعتين هيبدأوا من جديد',
  },
  PROPERTY_NOT_LOCKED: { status: 409, message: 'العقار مفتوح للتعديل بالفعل' },
  PROPERTY_NOT_IN_REVIEW: { status: 409, message: 'العقار ده مش في المراجعة دلوقتي' },
  OWNERSHIP_MISSING: { status: 409, message: 'مفيش مستند ملكية سليم لسه، فماينفعش يتعتمد' },
  COMPONENT_IN_USE: { status: 409, message: 'الجزء ده معروض. شيل العرض بتاعه الأول' },
  SCOPE_EXISTS: { status: 409, message: 'العقار كله معروض بالفعل بنفس العملية' },
  SOURCE_CHANGE_OPEN: { status: 409, message: 'فيه طلب تغيير مصدر لسه مستني قرار' },
  SOURCE_CHANGE_CLOSED: { status: 409, message: 'الطلب ده اتاخد فيه قرار خلاص' },
  DOCUMENT_NOT_READY: { status: 409, message: 'الملف لسه بيتفحص، استنى شوية' },
  NOT_VERIFIED: { status: 409, message: 'العقار لسه متوثقش' },
  LISTING_EXISTS: { status: 409, message: 'العرض ده ليه إعلان بالفعل' },
  LISTING_LIVE: { status: 409, message: 'وقّف الإعلان الأول وبعدين عدّل صوره' },
  LISTING_NOT_READY: { status: 409, message: 'الإعلان لسه ناقصه حاجة قبل النشر' },
  OWNER_NOT_AGREED: { status: 422, message: 'أكّد إن المالك موافق على الإعلان' },
  CONSENT_NOT_READY: {
    status: 409,
    message: 'ناقص سعر العرض أو مدة الموافقة أو الضريبة أو نص الرسالة',
  },
  OWNER_MISSING: { status: 409, message: 'سجّل رقم المالك الأول' },
  OWNER_STOPPED: { status: 409, message: 'المالك طلب وقف الرسايل' },
  CONSENT_WAITING: { status: 409, message: 'فيه رسالة اتبعتت للمالك النهارده ولسه مستنية رده' },
  AGREEMENT_EXISTS: { status: 409, message: 'فيه اتفاق ساري بالفعل' },
  AGREEMENT_ENDED: { status: 409, message: 'الاتفاق ده خلص أو اتلغى بالفعل' },
  NOT_BROKER_PROPERTY: { status: 409, message: 'مصدر العقار ده مش وسيط' },
  BROKER_IS_OWNER: { status: 422, message: 'رقم الوسيط هو رقم المالك' },
  OWN_PROPERTY: { status: 403, message: 'إنت اللي ضفت العقار ده، فلازم حد تاني يتأكد من المالك' },
  TOO_MANY_PHOTOS: { status: 409, message: 'أقصى عدد للصور 12' },
  DOCUMENT_BLOCKED: { status: 409, message: 'الملف ده مقفول لأنه ماعداش الفحص' },
  DOCUMENT_ERASED: { status: 409, message: 'صاحب الملف طلب إخفاء بياناته، فمابقاش يتفتح' },
  FILE_TOO_LARGE: { status: 413, message: 'الملف أكبر من 20 ميجا' },
  FILE_TYPE_REJECTED: { status: 415, message: 'الملف لازم يكون PDF أو صورة JPG أو PNG' },
  VALIDATION_FAILED: { status: 422, message: 'فيه بيانات محتاجة تتراجع' },
  PRIVACY_CONSENT_REQUIRED: { status: 422, message: 'لازم توافق على سياسة الخصوصية الأول' },
  OTP_INVALID: { status: 422, message: 'الكود مش صحيح' },
  OTP_EXPIRED: { status: 422, message: 'الكود انتهى، اطلب كود جديد' },
  OTP_EXHAUSTED: { status: 422, message: 'المحاولات خلصت، اطلب كود جديد' },
  TOTP_INVALID: { status: 422, message: 'كود تطبيق المصادقة مش صحيح' },
  INVALID_STAFF: { status: 422, message: 'بيانات الموظف محتاجة تتراجع' },
  AREA_REQUIRED: { status: 422, message: 'المبيعات وجامع البيانات لازم يبقى ليهم منطقة' },
  INVALID_POLICY: { status: 422, message: 'قيم السياسة مش صحيحة' },
  INVALID_PROPERTY: { status: 422, message: 'بيانات العقار محتاجة تتراجع' },
  PROPERTY_INCOMPLETE: { status: 422, message: 'لسه فيه بيانات ناقصة قبل المراجعة' },
  CHECKLIST_INCOMPLETE: { status: 422, message: 'قايمة المراجعة مش كاملة أو مش مطابقة للمستندات' },
  SALE_SCOPE_PARTIAL: { status: 422, message: 'البيع للعقار كله بس' },
  OWNER_NOT_INFORMED: { status: 422, message: 'لازم المالك يكون عارف إن رقمه معانا وليه' },
  OWNER_IS_STAFF: { status: 422, message: 'ده رقم شغل موظف. اكتب رقم المالك الشخصي' },
  SECOND_FACTOR_LOCKED: { status: 429, message: 'محاولات كتير، استنى ربع ساعة وجرّب تاني' },
  OTP_RATE_LIMITED: { status: 429, message: 'طلبت أكواد كتير، جرّب بعد شوية' },
  MESSAGE_CAP_REACHED: { status: 503, message: 'الرسائل متوقفة مؤقتًا، كلّمنا وهنساعدك' },
  UNAVAILABLE: { status: 503, message: 'الخدمة مش متاحة دلوقتي، جرّب بعد شوية' },
  INTERNAL: { status: 500, message: 'حصلت مشكلة عندنا، جرّب تاني' },
} as const satisfies Record<string, { status: number; message: string }>;

export type ErrorCode = keyof typeof ERRORS;
export const isErrorCode = (code: unknown): code is ErrorCode =>
  typeof code === 'string' && Object.hasOwn(ERRORS, code);

export const errorBody = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    /** Field path to message, for form errors. */
    fields: z.record(z.string(), z.string()).optional(),
    requestId: z.string(),
  }),
});
export type ErrorBody = z.infer<typeof errorBody>;

export const success = <T extends z.ZodType>(data: T) =>
  z.object({ data, meta: z.object({ requestId: z.string() }) });
