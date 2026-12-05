-- Synthetic TEST ONLY data for a disposable local Postgres. :n leads across 20 dealers
-- (dealer 20 inactive) and HGI direct (about 40%). Contacts repeat (about 2.5 submissions
-- each), emails vary in case and spaces, about 8% have no email (phone + name, or alone),
-- the same email appears at two dealerships, and created_at values tie in groups of 5.
insert into auth.users (id) select ('00000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 30) g;
insert into public.dealers (id, company_name, is_active)
select ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Synthetic Dealer ' || g, g <> 20 from generate_series(1, 20) g;
-- user 1 = HGI admin; users 2..21 = member of dealer 1..20; user 22 = signed in, no dealership
insert into public.home_guard_admins values ('00000000-0000-4000-8000-000000000001');
insert into public.dealer_users (user_id, dealer_id, role)
select ('00000000-0000-4000-8000-' || lpad((g + 1)::text, 12, '0'))::uuid, ('10000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, case when g % 2 = 0 then 'dealer_admin' else 'dealer_member' end from generate_series(1, 20) g;
insert into public.leads (id, dealer_id, first_name, last_name, email, phone, city, state, zip, status, created_at, updated_at, submission_id, door_configuration)
select
  ('aaaaaaaa-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
  case when c % 10 < 4 then null else ('10000000-0000-4000-8000-' || lpad((1 + (c / 10) % 20)::text, 12, '0'))::uuid end,
  case when g % 13 = 0 then 'Ána' else 'First' || c end,
  case when g % 29 = 0 then '' else 'Last' || (c % 997) end,
  case
    when c % 25 = 0 then ''                                   -- no email: phone + name
    when c % 51 = 0 then ''                                   -- no email (some also no phone): alone
    when g % 3 = 0 then '  Person' || c || '@Example.TEST '   -- same person, different case/spaces
    else 'person' || c || '@example.test' end,
  case when c % 51 = 0 then null when g % 2 = 0 then '+1 (317) 555-' || lpad((c % 10000)::text, 4, '0') else '317555' || lpad((c % 10000)::text, 4, '0') end,
  'City' || (c % 50), 'IN', lpad((46000 + c % 1000)::text, 5, '0'),
  case when g % 7 = 0 then 'contacted' when g % 11 = 0 then 'In_Progress' else 'new' end,
  timestamptz '2026-11-30 12:00:00+00' - ((g / 5) * (interval '400 days' * 5 / :n)),
  timestamptz '2026-11-30 12:00:00+00',
  gen_random_uuid(),
  jsonb_build_object('door', 'synthetic', 'n', g, 'pad', repeat('x', 1500))
from (select g, (g::bigint * 7919) % greatest(:n / 5 * 2, 1) as c from generate_series(1, :n) g) s;
-- the same email at two dealerships stays two contacts
update public.leads set email = 'shared@example.test', dealer_id = '10000000-0000-4000-8000-000000000002' where id = 'aaaaaaaa-0000-4000-8000-000000000001';
update public.leads set email = 'shared@example.test', dealer_id = '10000000-0000-4000-8000-000000000003' where id = 'aaaaaaaa-0000-4000-8000-000000000002';
analyze;
