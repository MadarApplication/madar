-- DEMO data for local development only. `supabase db reset` loads it; staging and production never do.
-- The privacy text is a placeholder: the real wording comes from the lawyer (L-04).
insert into app.content_versions (kind, version_no, body_ar)
values ('privacy', 1, 'نص تجريبي لسياسة الخصوصية، مش النص القانوني.');
