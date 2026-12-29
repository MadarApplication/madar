-- DEMO data for local development only. `supabase db reset` loads it; staging and production never do.
-- The privacy text is a placeholder: the real wording comes from the lawyer (L-04).
insert into app.content_versions (kind, version_no, body_ar)
values ('privacy', 1, 'نص تجريبي لسياسة الخصوصية، مش النص القانوني.');

-- DEMO wording and tax figures, so that a viewing can be asked for locally. The wording needs the
-- lawyer (L-04) and the tax treatment the accountant (D-04). Neither is ever loaded in production.
insert into app.content_versions (kind, version_no, body_ar) values ('ack', 1,
  'نص تجريبي: مدار هي اللي عرضت عليّا العقار ده، ولو الصفقة تمت أدفع العمولة المكتوبة تحت.');
insert into app.policy_versions (version_no, effective_at, reason, values)
  select 2, now(), 'DEMO tax figures for local development',
    values || '{"vat_rate": "0.14", "vat_mode": "added"}' from app.policy_versions where version_no = 1;
