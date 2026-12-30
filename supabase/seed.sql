-- DEMO data for local development only. `supabase db reset` loads it; staging and production never do.
-- The privacy text is a placeholder: the real wording comes from the lawyer (L-04).
insert into app.content_versions (kind, version_no, body_ar)
values ('privacy', 1, 'نص تجريبي لسياسة الخصوصية، مش النص القانوني.');

-- DEMO wording, tax figures and consent term, so that a viewing and an owner's consent can be asked
-- for locally. The wording needs the lawyer (L-04), the tax treatment the accountant (D-04) and the
-- term the owner (D-18). None of them is ever loaded in production.
insert into app.content_versions (kind, version_no, body_ar) values ('ack', 1,
  'نص تجريبي: مدار هي اللي عرضت عليّا العقار ده، ولو الصفقة تمت أدفع العمولة المكتوبة تحت.');
insert into app.content_versions (kind, version_no, body_ar) values ('owner_consent', 1,
  'نص تجريبي: هنعرض عقارك على عملائنا ببلاش، ولو الصفقة تمت لعميل جبناه بتدفع لمدار العمولة المكتوبة تحت.');
insert into app.policy_versions (version_no, effective_at, reason, values)
  select 2, now(), 'DEMO tax figures for local development',
    values || '{"vat_rate": "0.14", "vat_mode": "added", "consent_months": 6}' from app.policy_versions where version_no = 1;
