\set ON_ERROR_STOP 1
select not exists (select 1 from pg_proc where proname = 'update_main_hgi_branding') as fn_gone,
  has_table_privilege('authenticated', 'public.home_guard_settings', 'UPDATE') as auth_update,
  has_table_privilege('anon', 'public.home_guard_settings', 'UPDATE') as anon_update,
  exists (select 1 from information_schema.columns where table_name = 'home_guard_settings' and column_name = 'door_builder_appearance') as columns_kept,
  (select primary_color from public.home_guard_settings) = '#ce0e2d' as data_kept,
  not exists (select 1 from pg_constraint where conrelid = 'public.home_guard_settings'::regclass and contype = 'c') as checks_gone \gset
\if :fn_gone
\else
select 1/0;
\endif
\if :auth_update
\else
select 1/0;
\endif
\if :anon_update
\else
select 1/0;
\endif
\if :columns_kept
\else
select 1/0;
\endif
\if :data_kept
\else
select 1/0;
\endif
\if :checks_gone
\else
select 1/0;
\endif
insert into public.test_results values ('rollback restores grants, drops the rpc and checks, keeps data');
