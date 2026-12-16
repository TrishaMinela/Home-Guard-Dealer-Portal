-- Disposable empty PostgreSQL 17 cluster only. Run with psql -X -v ON_ERROR_STOP=1.
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.dealers(id uuid primary key);
create table public.leads(id uuid primary key default gen_random_uuid(),
 dealer_id uuid references public.dealers, submission_id uuid unique, source text,
 created_at timestamptz not null default now(), email text);
alter table public.leads enable row level security;
grant select on public.leads to service_role;
insert into public.dealers values ('f465dcd5-018b-4f48-a814-aa6072893144'), ('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa');
insert into public.leads(dealer_id,submission_id,source)
select 'f465dcd5-018b-4f48-a814-aa6072893144', md5(i::text)::uuid, 'door_builder' from generate_series(1,6) i;
insert into public.leads(dealer_id,submission_id,source) values
('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',md5('7')::uuid,'door_builder'),
('f465dcd5-018b-4f48-a814-aa6072893144',md5('8')::uuid,'other');
\ir ../../supabase/proposed/NOT_APPLIED_eurotech_lp.sql
\ir ../../supabase/proposed/NOT_APPLIED_eurotech_lp_rollback.sql
do $$ begin
 assert to_regclass('public.lp_settings') is null and to_regclass('public.lp_deliveries') is null;
 assert to_regclass('public.lp_reconciliation') is null and to_regprocedure('public.lp_guard_claim()') is null;
 assert (select count(*) from public.leads) = 8;
end $$;
\ir ../../supabase/proposed/NOT_APPLIED_eurotech_lp.sql
do $$ declare r text; t text; begin
 foreach r in array array['anon','authenticated'] loop
  foreach t in array array['lp_settings','lp_deliveries','lp_reconciliation'] loop
   assert not has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES');
   assert not has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER');
  end loop;
 end loop;
 assert (select count(*) from pg_class where relname in ('lp_settings','lp_deliveries') and relrowsecurity) = 2;
 assert not has_table_privilege('service_role','lp_deliveries','DELETE,TRUNCATE');
 assert not has_column_privilege('service_role','lp_deliveries','submission_id','UPDATE');
 assert not has_column_privilege('service_role','lp_deliveries','status','INSERT');
end $$;
do $$ begin
 assert (select count(*) = 8 and count(quote_contact_consent) = 0 from public.leads);
 assert (select column_default is null from information_schema.columns
   where table_schema = 'public' and table_name = 'leads' and column_name = 'quote_contact_consent');
 update public.leads set quote_contact_consent = false where submission_id = md5('1')::uuid;
 update public.leads set quote_contact_consent = true where submission_id = md5('2')::uuid;
 assert (select quote_contact_consent is false from public.leads where submission_id = md5('1')::uuid);
 assert (select quote_contact_consent is true from public.leads where submission_id = md5('2')::uuid);
 assert (select quote_contact_consent is null from public.leads where submission_id = md5('3')::uuid);
end $$;
set role service_role;
do $$ declare dealer uuid := 'f465dcd5-018b-4f48-a814-aa6072893144'; i int; begin
 insert into public.lp_settings(dealer_id,updated_by) values (dealer,gen_random_uuid());
 assert (select srs_id = 710 and utm_content is null and utm_term is null and not enabled from public.lp_settings);
 begin update public.lp_settings set srs_id = 0; raise exception 'bad source accepted'; exception when check_violation then null; end;
 begin update public.lp_settings set srs_id = 1; raise exception 'other source accepted'; exception when check_violation then null; end;
 begin update public.lp_settings set utm_content = repeat('a',1001); raise exception 'overflow'; exception when check_violation then null; end;
 begin update public.lp_settings set utm_content = ''; raise exception 'empty'; exception when check_violation then null; end;
 begin update public.lp_settings set utm_term = E'\t'; raise exception 'blank'; exception when check_violation then null; end;
 update public.lp_settings set utm_content = 'ad-a', utm_term = null;
 assert (select utm_content = 'ad-a' and utm_term is null and srs_id = 710 from public.lp_settings);
 begin update public.lp_settings set dealer_id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'; raise exception 'wrong dealer'; exception when check_violation then null; end;
 for i in 7..9 loop
  begin insert into public.lp_deliveries(dealer_id,submission_id) values(dealer,md5(i::text)::uuid);
   raise exception 'unmatched lead'; exception when check_violation then null; end;
 end loop;
 insert into public.lp_deliveries(dealer_id,submission_id) select dealer, md5(n::text)::uuid from generate_series(1,5) n;
 begin insert into public.lp_deliveries(dealer_id,submission_id) values(dealer,md5('1')::uuid);
  raise exception 'duplicate'; exception when unique_violation then null; end;
 begin update public.lp_deliveries set status='succeeded'; raise exception 'missing ID'; exception when check_violation then null; end;
 update public.lp_deliveries set status='succeeded',lead_id='123',http_status=200 where submission_id=md5('1')::uuid;
 begin update public.lp_deliveries set status='review',lead_id=null where submission_id=md5('1')::uuid;
  raise exception 'overwritten'; exception when check_violation then null; end;
 update public.lp_deliveries set status='review' where submission_id=md5('2')::uuid;
 update public.lp_deliveries set status='failed' where submission_id=md5('3')::uuid;
 update public.lp_deliveries set status='invalid' where submission_id=md5('4')::uuid;
 assert (select count(*) from public.lp_reconciliation) = 6;
 assert (select count(distinct status) from public.lp_reconciliation) = 6;
 assert (select lead_id='123' and updated_at>=claimed_at from public.lp_reconciliation where status='succeeded');
 assert (select count(*) from information_schema.columns where table_name='lp_reconciliation') = 6;
end $$;
reset role;
